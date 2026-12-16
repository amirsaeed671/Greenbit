import { Conflict, type BlobStore } from './relay.js';

/**
 * Supabase Postgres as the relay's storage: table `relay_chains` (supabase/migrations), one row
 * per sync chain, reached through Supabase's REST API (PostgREST) with plain fetch.
 *
 * Conditional writes map onto single statements, so they're atomic:
 * - create only if absent: INSERT, which fails on the primary key if the row exists;
 * - replace if unchanged: UPDATE … WHERE etag = <the one the client saw>; no row updated = conflict;
 * - repair: an upsert.
 * Each write sets a new UUID etag. The relay's etags are quoted strings ("…"), as HTTP's are.
 */
export interface SupabaseConfig {
  url: string;
  /** The project's secret key (sb_secret_…) or legacy service_role key. Server-side only. */
  key: string;
  table?: string;
  fetch?: typeof fetch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quote = (u: string) => `"${u}"`;
const unquote = (e: string) => e.replace(/^"|"$/g, '');

export function supabaseStore({ url, key, table = 'relay_chains', fetch: f = fetch }: SupabaseConfig): BlobStore {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/${table}`;
  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too; the newer sb_secret_ keys don't.
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;

  const call = (method: string, query: string, init: { body?: unknown; prefer?: string } = {}) =>
    f(`${base}?${query}`, {
      method,
      headers: { ...headers, ...(init.prefer ? { prefer: init.prefer } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  const fail = async (what: string, r: Response) => new Error(`supabase ${what}: ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
  const byId = (path: string) => `id=eq.${encodeURIComponent(path)}`;

  async function currentEtag(path: string): Promise<string | undefined> {
    const r = await call('GET', `${byId(path)}&select=etag`);
    if (!r.ok) return undefined;
    const rows = (await r.json()) as { etag: string }[];
    return rows[0] ? quote(rows[0].etag) : undefined;
  }

  return {
    async read(path, ifNoneMatch) {
      // Most reads are polls that find nothing new: check the small etag first, so the (up to
      // 4 MB) data only leaves the database when it has changed.
      // No row, or a failed lookup, falls through to the full read, which tells them apart.
      if (ifNoneMatch && (await currentEtag(path)) === ifNoneMatch) return 'not-modified';
      const r = await call('GET', `${byId(path)}&select=data,etag`);
      if (!r.ok) throw await fail('read', r);
      const rows = (await r.json()) as { data: string; etag: string }[];
      return rows[0] ? { text: rows[0].data, etag: quote(rows[0].etag) } : null;
    },

    async write(path, text, ifMatch) {
      const etag = crypto.randomUUID();
      const row = { id: path, data: text, etag, updated_at: new Date().toISOString() };

      if (ifMatch === '*') {
        const r = await call('POST', 'on_conflict=id', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
        if (!r.ok) throw await fail('upsert', r);
        return { etag: quote(etag) };
      }

      if (ifMatch === null) {
        const r = await call('POST', '', { body: row, prefer: 'return=minimal' });
        if (r.status === 409) throw new Conflict(await currentEtag(path));
        if (!r.ok) throw await fail('insert', r);
        return { etag: quote(etag) };
      }

      // A tag that isn't one of ours (e.g. from the old Blob store) can't match: a plain conflict,
      // after which the client pulls the current copy and retries with its tag.
      const want = unquote(ifMatch);
      if (!UUID.test(want)) throw new Conflict(await currentEtag(path));
      const r = await call('PATCH', `${byId(path)}&etag=eq.${want}&select=etag`, {
        body: { data: text, etag, updated_at: row.updated_at },
        prefer: 'return=representation',
      });
      if (!r.ok) throw await fail('update', r);
      const rows = (await r.json()) as unknown[];
      if (rows.length === 0) throw new Conflict(await currentEtag(path));
      return { etag: quote(etag) };
    },

    async remove(path) {
      const r = await call('DELETE', byId(path), { prefer: 'return=minimal' });
      if (!r.ok) throw await fail('delete', r);
    },
  };
}

/** The store from the environment, or null when Supabase isn't configured. */
export function supabaseStoreFromEnv(env: Record<string, string | undefined> = process.env): BlobStore | null {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? supabaseStore({ url, key }) : null;
}
