// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { migratingStore } from './migratingStore';
import { handle, MemoryStore } from './relay';

const KEY = 'c'.repeat(64);
const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x/api/sync', { method, headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });

async function setup() {
  const old = new MemoryStore();
  const next = new MemoryStore();
  await old.write('unrelated', 'x', null); // so the two stores' version tags differ, as Blob's and Supabase's do
  await old.remove('unrelated');
  // A chain that exists only in the old store, as every chain does on switch-over day.
  const { etag: oldEtag } = await (await handle(req('PUT', { data: 'from-blob', ifMatch: null }), old)).json();
  return { old, next, oldEtag, store: migratingStore(next, old) };
}

describe('migrating relay store', () => {
  it('copies a chain over on first read and serves the new copy from then on', async () => {
    const { old, next, oldEtag, store } = await setup();
    // A device polling with the old store's etag gets the data (with a new etag), not a 304.
    const r = await handle(req('GET', undefined, { 'if-none-match': oldEtag }), store);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.data).toBe('from-blob');
    expect(body.etag).not.toBe(oldEtag);
    expect(next.size).toBe(1);
    expect((await handle(req('GET', undefined, { 'if-none-match': body.etag }), store)).status).toBe(304);
    // Later writes go to the new store only.
    expect((await handle(req('PUT', { data: 'newer', ifMatch: body.etag }), store)).status).toBe(200);
    expect(await old.read(`greenbit-sync/v1/${await hash(KEY)}.json`)).toMatchObject({ text: 'from-blob' });
  });

  it('a write with an old-store etag conflicts, and the pull that follows migrates', async () => {
    const { oldEtag, store } = await setup();
    expect((await handle(req('PUT', { data: 'mine', ifMatch: oldEtag }), store)).status).toBe(412);
    const { etag, data } = await (await handle(req('GET'), store)).json();
    expect(data).toBe('from-blob');
    expect((await handle(req('PUT', { data: 'merged', ifMatch: etag }), store)).status).toBe(200);
  });

  it('won’t let a create-only write hide a chain that hasn’t moved yet', async () => {
    const { next, store } = await setup();
    expect((await handle(req('PUT', { data: 'only-mine', ifMatch: null }), store)).status).toBe(412);
    expect(next.size).toBe(0);
    expect(await (await handle(req('GET'), store)).json()).toMatchObject({ data: 'from-blob' });
  });

  it('brand-new chains work as before: empty, then created in the new store', async () => {
    const store = migratingStore(new MemoryStore(), new MemoryStore());
    expect((await handle(req('GET'), store)).status).toBe(204);
    expect((await handle(req('PUT', { data: 'first', ifMatch: null }), store)).status).toBe(200);
    expect(await (await handle(req('GET'), store)).json()).toMatchObject({ data: 'first' });
  });

  it('two devices migrating at once end up with one copy', async () => {
    const { next, store } = await setup();
    const [a, b] = await Promise.all([handle(req('GET'), store), handle(req('GET'), store)]);
    const ea = (await a.json()).etag;
    const eb = (await b.json()).etag;
    expect(ea).toBe(eb);
    expect(next.size).toBe(1);
  });

  it('deleting removes the chain from both stores, so it can’t come back', async () => {
    const { old, next, store } = await setup();
    await handle(req('GET'), store);
    expect((await handle(req('DELETE'), store)).status).toBe(204);
    expect(old.size).toBe(0);
    expect(next.size).toBe(0);
    expect((await handle(req('GET'), store)).status).toBe(204);
  });
});

async function hash(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
