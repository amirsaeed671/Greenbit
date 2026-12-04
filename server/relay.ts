/**
 * Greenbit sync relay: stores one opaque, client-encrypted blob per sync chain.
 *
 * - The client sends its relay key (derived from the sync code) as a bearer token.
 *   The storage path is SHA-256(relay key), so the key itself is never stored and
 *   only someone holding the sync code can read or write the chain.
 * - Writes are conditional on the ETag the client last saw, so two devices
 *   can't silently overwrite each other; the loser re-merges and retries.
 * - The relay never sees plaintext and keeps no accounts or logs of content.
 */
export interface StoredBlob {
  text: string;
  etag: string;
}

export class Conflict extends Error {
  constructor(readonly current?: string) {
    super('conflict');
  }
}

export interface BlobStore {
  read(path: string, ifNoneMatch?: string): Promise<StoredBlob | 'not-modified' | null>;
  /** ifMatch: replace only if current etag matches; null: create only if absent; '*': write unconditionally (repair). */
  write(path: string, text: string, ifMatch: string | null): Promise<{ etag: string }>;
  remove(path: string): Promise<void>;
}

/**
 * Version tags can come back "weak" (W/"…") when a read passes through a CDN edge that
 * re-encodes the response (seen from the Singapore region), while the store compares writes
 * against the strong form. Same version either way, so always compare the strong form.
 */
export const strongEtag = (e: string) => e.replace(/^W\//i, '');

export const MAX_BYTES = 4 * 1024 * 1024; // Vercel function body limit is 4.5 MB

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function chainPath(req: Request): Promise<string | null> {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('authorization') ?? '');
  return m ? `greenbit-sync/v1/${await sha256Hex(m[1])}.json` : null;
}

/** One line per request for debugging: chain id prefix (a hash, not the key), method, status, etags. */
// Only conflicts are logged (to diagnose sync problems); normal reads and writes leave no trace.
const trace = (path: string, what: Record<string, unknown>) => console.log(JSON.stringify({ relay: path.slice(16, 24), ...what }));

/**
 * Origins allowed to call the relay from a browser context other than the web app itself:
 * the Android app's WebView (Capacitor serves the app from https://localhost).
 * Native clients (the Android widgets' Kotlin sync) don't use CORS at all.
 */
export const CORS_ORIGINS = ['https://localhost'];

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin || !CORS_ORIGINS.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, PUT, DELETE',
    'access-control-allow-headers': 'authorization, content-type, if-none-match',
    'access-control-expose-headers': 'etag',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

export async function handle(req: Request, store: BlobStore): Promise<Response> {
  const extra = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...extra, 'cache-control': 'no-store' } });
  const res = await route(req, store);
  for (const [k, v] of Object.entries(extra)) res.headers.set(k, v);
  return res;
}

async function route(req: Request, store: BlobStore): Promise<Response> {
  const path = await chainPath(req);
  if (!path) return json(401, { error: 'Missing or malformed sync key' });

  try {
    if (req.method === 'GET') {
      const inm = req.headers.get('if-none-match');
      const ifNoneMatch = inm ? strongEtag(inm) : undefined;
      const r = await store.read(path, ifNoneMatch);
      if (r === 'not-modified') return new Response(null, { status: 304, headers: { etag: ifNoneMatch!, 'cache-control': 'no-store' } });
      // Empty chain: 204 rather than 404, so browsers don't log it as an error.
      if (!r) return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      const etag = strongEtag(r.etag);
      return json(200, { etag, data: r.text }, { etag });
    }

    if (req.method === 'PUT') {
      const len = Number(req.headers.get('content-length') ?? 0);
      if (len > MAX_BYTES) return json(413, { error: 'Sync data too large' });
      const body = (await req.json().catch(() => null)) as { data?: unknown; ifMatch?: unknown; force?: unknown } | null;
      if (!body || typeof body.data !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.data)) return json(400, { error: 'Body must be { data: base64url, ifMatch: string | null }' });
      if (body.data.length > MAX_BYTES) return json(413, { error: 'Sync data too large' });
      // force: a client-side "Repair" that has just merged the latest copy overwrites unconditionally.
      const ifMatch = body.force === true ? '*' : typeof body.ifMatch === 'string' ? strongEtag(body.ifMatch) : null;
      try {
        const etag = strongEtag((await store.write(path, body.data, ifMatch)).etag);
        return json(200, { etag }, { etag });
      } catch (e) {
        if (e instanceof Conflict) {
          trace(path, { m: 'PUT', s: 412, ifMatch, current: e.current ?? null });
          return json(412, { error: 'Changed on another device; pull and retry', current: e.current ?? null });
        }
        throw e;
      }
    }

    if (req.method === 'DELETE') {
      await store.remove(path);
      return new Response(null, { status: 204 });
    }

    return json(405, { error: 'Method not allowed' }, { allow: 'GET, PUT, DELETE, OPTIONS' });
  } catch (e) {
    console.error('relay error', e);
    return json(502, { error: 'Storage unavailable, try again shortly' });
  }
}

/** For tests and local development. */
export class MemoryStore implements BlobStore {
  private m = new Map<string, StoredBlob>();
  private n = 0;
  async read(path: string, ifNoneMatch?: string) {
    const b = this.m.get(path);
    if (!b) return null;
    return ifNoneMatch && ifNoneMatch === b.etag ? ('not-modified' as const) : b;
  }
  async write(path: string, text: string, ifMatch: string | null) {
    const cur = this.m.get(path);
    if (ifMatch !== '*' && (ifMatch === null ? !!cur : cur?.etag !== ifMatch)) throw new Conflict(cur?.etag);
    const etag = `"e${++this.n}"`;
    this.m.set(path, { text, etag });
    return { etag };
  }
  async remove(path: string) {
    this.m.delete(path);
  }
  get size() {
    return this.m.size;
  }
}
