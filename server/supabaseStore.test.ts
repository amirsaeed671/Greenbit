// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handle } from './relay';
import { supabaseStore, supabaseStoreFromEnv } from './supabaseStore';

/**
 * A stand-in for Supabase's REST API (PostgREST) over one table, implementing just what the store
 * uses: eq filters on id and etag, select, insert (409 on a duplicate key), upsert and delete.
 */
function fakeSupabase() {
  const rows = new Map<string, { id: string; data: string; etag: string; updated_at: string }>();
  const calls: { method: string; url: string; headers: Record<string, string> }[] = [];
  const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ method, url: url.toString(), headers });
    if (url.pathname !== '/rest/v1/relay_chains') return reply(404, { message: 'no such table' });
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    const etagFilter = url.searchParams.get('etag')?.replace(/^eq\./, '');
    const cols = url.searchParams.get('select')?.split(',');
    const pick = (r: Record<string, string>) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c]])) : r);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const cur = id ? rows.get(id) : undefined;
    switch (method) {
      case 'GET':
        return reply(200, cur ? [pick(cur)] : []);
      case 'POST':
        if (rows.has(body.id) && !headers.prefer?.includes('merge-duplicates')) return reply(409, { code: '23505', message: 'duplicate key' });
        rows.set(body.id, body);
        return reply(201);
      case 'PATCH': {
        const hit = cur && (!etagFilter || cur.etag === etagFilter) ? [cur] : [];
        for (const r of hit) Object.assign(r, body);
        return reply(200, hit.map(pick));
      }
      case 'DELETE':
        if (id) rows.delete(id);
        return reply(204);
    }
    return reply(405);
  }) as typeof globalThis.fetch;
  return { fetch, rows, calls };
}

const KEY = 'b'.repeat(64);
const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x/api/sync', { method, headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });

describe('Supabase relay store', () => {
  const setup = (key = 'sb_secret_test') => {
    const sb = fakeSupabase();
    return { sb, store: supabaseStore({ url: 'https://proj.supabase.co/', key, fetch: sb.fetch }) };
  };

  it('works through the relay: create, read, 304, conditional update and conflicts', async () => {
    const { sb, store } = setup();
    expect((await handle(req('GET'), store)).status).toBe(204);
    const c = await handle(req('PUT', { data: 'abc', ifMatch: null }), store);
    expect(c.status).toBe(200);
    const { etag } = await c.json();
    expect(etag).toMatch(/^"[0-9a-f-]{36}"$/);
    expect((await handle(req('PUT', { data: 'zzz', ifMatch: null }), store)).status).toBe(412);
    expect(await (await handle(req('GET'), store)).json()).toEqual({ etag, data: 'abc' });

    // An unchanged poll only fetches the etag, never the data.
    const before = sb.calls.length;
    expect((await handle(req('GET', undefined, { 'if-none-match': etag }), store)).status).toBe(304);
    expect(sb.calls.slice(before).map((c) => new URL(c.url).searchParams.get('select'))).toEqual(['etag']);

    const u = await handle(req('PUT', { data: 'def', ifMatch: etag }), store);
    expect(u.status).toBe(200);
    const next = (await u.json()).etag;
    expect(next).not.toBe(etag);
    const stale = await handle(req('PUT', { data: 'old', ifMatch: etag }), store);
    expect(stale.status).toBe(412);
    expect((await stale.json()).current).toBe(next);
    expect([...sb.rows.values()].map((r) => r.data)).toEqual(['def']);
  });

  it('a weak or foreign version tag is handled: W/ matches, an old Blob etag just conflicts', async () => {
    const { store } = setup();
    const { etag } = await (await handle(req('PUT', { data: 'one', ifMatch: null }), store)).json();
    expect((await handle(req('PUT', { data: 'two', ifMatch: `W/${etag}` }), store)).status).toBe(200);
    expect((await handle(req('PUT', { data: 'x', ifMatch: '"0x8DE3A1B2C3D4E5F"' }), store)).status).toBe(412);
  });

  it('force overwrites (repair), and delete removes the row', async () => {
    const { sb, store } = setup();
    await handle(req('PUT', { data: 'one', ifMatch: null }), store);
    expect((await handle(req('PUT', { data: 'fixed', ifMatch: '"nope"', force: true }), store)).status).toBe(200);
    expect(await (await handle(req('GET'), store)).json()).toMatchObject({ data: 'fixed' });
    expect((await handle(req('DELETE'), store)).status).toBe(204);
    expect(sb.rows.size).toBe(0);
  });

  it('keys each chain by the hashed relay key, never the key itself', async () => {
    const { sb, store } = setup();
    await handle(req('PUT', { data: 'abc', ifMatch: null }), store);
    const [id] = [...sb.rows.keys()];
    expect(id).toMatch(/^greenbit-sync\/v1\/[0-9a-f]{64}\.json$/);
    expect(JSON.stringify(sb.calls)).not.toContain(KEY);
  });

  it('sends secret keys as apikey only, and legacy JWT keys as a bearer token too', async () => {
    const a = setup('sb_secret_abc');
    await a.store.read('p');
    expect(a.sb.calls[0].headers).toMatchObject({ apikey: 'sb_secret_abc' });
    expect(a.sb.calls[0].headers.authorization).toBeUndefined();
    expect(a.sb.calls[0].url).toBe('https://proj.supabase.co/rest/v1/relay_chains?id=eq.p&select=data,etag');
    const b = setup('eyJhbGciOi.legacy');
    await b.store.read('p');
    expect(b.sb.calls[0].headers.authorization).toBe('Bearer eyJhbGciOi.legacy');
  });

  it('reports storage failures as 502, not as a missing chain or a conflict', async () => {
    const store = supabaseStore({ url: 'https://p.supabase.co', key: 'k', fetch: (async () => new Response('down', { status: 503 })) as typeof fetch });
    expect((await handle(req('GET'), store)).status).toBe(502);
    expect((await handle(req('PUT', { data: 'a', ifMatch: null }), store)).status).toBe(502);
  });

  it('is only used when both settings are present', () => {
    expect(supabaseStoreFromEnv({})).toBeNull();
    expect(supabaseStoreFromEnv({ SUPABASE_URL: 'https://p.supabase.co' })).toBeNull();
    expect(supabaseStoreFromEnv({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SECRET_KEY: 'k' })).not.toBeNull();
    expect(supabaseStoreFromEnv({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' })).not.toBeNull();
  });
});
