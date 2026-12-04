/**
 * Cross-implementation sync vectors (plan §6.1): the web code's answers for fixed inputs,
 * checked by Vitest (src/sync/vectors.test.ts) and by the Kotlin tests (android/sync-core).
 *
 *   npx tsx scripts/sync-vectors.ts          write fixtures/sync-vectors/*.json
 *   npx tsx scripts/sync-vectors.ts --check  fail if the files are out of date
 *
 * Everything here is deterministic: fixed seeds, fixed IVs, fixed clocks.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { decode, encode, receive, tick, type Clock } from '../src/core/hlc';
import { b64u, deriveKeys, open, seal } from '../src/sync/crypto';
import { emptyState, mergeStates, type SyncState } from '../src/sync/merge';

const DIR = new URL('../fixtures/sync-vectors/', import.meta.url);
const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i) & 0xff);
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

const SEEDS = [bytes(32, () => 0), bytes(32, (i) => i), bytes(32, (i) => 255 - i * 7), bytes(32, (i) => (i * 37 + 11) ^ 0x5a)];

async function keys() {
  return {
    about: 'seed (base64url) → relay key (hex), raw AES key (hex) and fingerprint. HKDF-SHA256, salt "greenbit-sync-v1", info relay-key / encryption-key / fingerprint.',
    cases: await Promise.all(
      SEEDS.map(async (seed) => {
        const k = await deriveKeys(seed);
        const raw = await hkdfRaw(seed);
        return { seed: b64u.enc(seed), relayKey: k.relayKey, encKey: hex(raw), fingerprint: k.fingerprint };
      }),
    ),
  };
}

async function hkdfRaw(seed: Uint8Array): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', seed as BufferSource, 'HKDF', false, ['deriveBits']);
  const te = new TextEncoder();
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('greenbit-sync-v1'), info: te.encode('encryption-key') }, base, 256));
}

const PAYLOADS: unknown[] = [
  {},
  { v: 1, at: '2026-12-09T10:00:00.000Z', tables: { tasks: [{ id: 't1', title: 'Pay rent ✓ — ünïcødé 🌱', hlc: '0miuxv7k0:0000:abc' }] } },
  { big: 'x'.repeat(20000), n: [1, 2.5, -3, 1e21, null, true], nested: { a: { b: { c: ['deep'] } } } },
];

async function decrypt() {
  const cases = [];
  for (const [i, value] of PAYLOADS.entries()) {
    const seed = SEEDS[i % SEEDS.length];
    const k = await deriveKeys(seed);
    const iv = bytes(12, (j) => j * 17 + i);
    cases.push({ seed: b64u.enc(seed), iv: hex(iv), sealed: await seal(k.encKey, value, iv), json: JSON.stringify(value) });
  }
  return { about: 'Blobs sealed by the web code (gzip → AES-256-GCM, base64url(iv ‖ ciphertext‖tag)). Opening must give exactly `json`.', cases };
}

function hlc() {
  type Op = { op: 'tick'; now: number } | { op: 'receive'; remote: string; now: number };
  const runs: { device: string; start: Clock | null; ops: Op[] }[] = [
    { device: 'dev1', start: null, ops: [{ op: 'tick', now: 1000 }, { op: 'tick', now: 1000 }, { op: 'tick', now: 999 }, { op: 'tick', now: 2000 }] },
    {
      device: 'phone-w',
      start: { ms: 5000, counter: 3, device: 'phone-w' },
      ops: [
        { op: 'receive', remote: encode({ ms: 5000, counter: 7, device: 'web' }), now: 4000 },
        { op: 'receive', remote: encode({ ms: 4000, counter: 9, device: 'web' }), now: 4000 },
        { op: 'receive', remote: encode({ ms: 9000, counter: 2, device: 'web' }), now: 6000 },
        { op: 'tick', now: 7000 },
        { op: 'receive', remote: encode({ ms: 1, counter: 0, device: 'old' }), now: 1_765_000_000_000 },
        { op: 'tick', now: 1_765_000_000_000 },
      ],
    },
    { device: 'a:b', start: null, ops: [{ op: 'receive', remote: '00000000a:0001:x:y', now: 5 }] },
  ];
  return {
    about: 'Clock steps: each op gives the encoded stamp after it. tick = local edit, receive = remote stamp observed. A null start is { ms: 0, counter: 0 }.',
    runs: runs.map((r) => {
      let c: Clock = r.start ?? { ms: 0, counter: 0, device: r.device };
      return {
        ...r,
        start: r.start ? encode(r.start) : null,
        ops: r.ops.map((o) => {
          c = o.op === 'tick' ? tick(c, o.now) : receive(c, o.remote, o.now);
          return { ...o, expect: encode(c) };
        }),
      };
    }),
    decode: ['0000000rs:0000:dev1', '00000003v:000a:a:b:c', '0miuxv7k0:00zz:abc'].map((s) => ({ stamp: s, ...decode(s) })),
  };
}

function merge() {
  const NOW = Date.parse('2026-12-09T12:00:00.000Z');
  const st = (tables: Partial<SyncState['tables']>, settings?: SyncState['settings']): SyncState => ({ ...emptyState(), tables: { ...emptyState().tables, ...tables }, settings });
  const t = (id: string, hlc: string, extra: Record<string, unknown> = {}) => ({ id, hlc, title: `${id}@${hlc}`, ...extra }) as never;
  const recent = '2026-12-01T00:00:00.000Z';
  const old = '2026-09-01T00:00:00.000Z';
  const cases: { name: string; local: SyncState; remote: SyncState | null }[] = [
    { name: 'first device: nothing on the relay', local: st({ tasks: [t('a', '2:0:p')] }), remote: null },
    { name: 'remote only', local: st({}), remote: st({ notes: [t('n', '1:0:w')] }) },
    { name: 'remote newer wins', local: st({ tasks: [t('a', '1:0:p')] }), remote: st({ tasks: [t('a', '2:0:w')] }) },
    { name: 'local newer wins', local: st({ tasks: [t('a', '3:0:p')] }), remote: st({ tasks: [t('a', '2:0:w')] }) },
    { name: 'equal stamps are the same version', local: st({ tasks: [t('a', '2:0:p', { title: 'local copy' })] }), remote: st({ tasks: [t('a', '2:0:p', { title: 'remote copy' })] }) },
    { name: 'counter breaks a same-ms tie', local: st({ tasks: [t('a', '2:1:p')] }), remote: st({ tasks: [t('a', '2:0:z')] }) },
    { name: 'device id breaks a full tie', local: st({ tasks: [t('a', '2:0:p-w')] }), remote: st({ tasks: [t('a', '2:0:p')] }) },
    { name: 'recent tombstone wins and is kept', local: st({ tasks: [t('a', '1:0:p')] }), remote: st({ tasks: [t('a', '5:0:w', { deletedAt: recent })] }) },
    { name: 'old tombstone is purged everywhere', local: st({ tasks: [t('a', '5:0:p', { deletedAt: old })] }), remote: st({ tasks: [t('a', '5:0:p', { deletedAt: old })] }) },
    { name: 'edit after delete resurrects', local: st({ habits: [t('h', '9:0:p')] }), remote: st({ habits: [t('h', '5:0:w', { deletedAt: recent })] }) },
    { name: 'settings: remote newer', local: st({}, { value: { weekStartsOn: 1 }, hlc: '1:0:p' }), remote: st({}, { value: { weekStartsOn: 0 }, hlc: '2:0:w' }) },
    { name: 'settings: local only', local: st({}, { value: { weekStartsOn: 0 }, hlc: '1:0:p' }), remote: st({}) },
    {
      name: 'mixed tables',
      local: st({ tasks: [t('a', '1:0:p'), t('b', '4:0:p')], entries: [t('e1', '3:0:p')], goals: [t('g', '1:0:p')] }),
      remote: st({ tasks: [t('a', '2:0:w'), t('c', '1:0:w')], entries: [t('e1', '3:0:p')], projects: [t('p', '1:0:w')] }),
    },
  ];
  return {
    about: 'mergeStates(local, remote, now) → result. `now` is epoch ms; result.state.at is new Date(now).toISOString().',
    now: NOW,
    cases: cases.map((c) => ({ ...c, expect: mergeStates(c.local, c.remote, NOW) })),
  };
}

async function decryptStillValid(url: URL): Promise<boolean> {
  try {
    const file = JSON.parse(readFileSync(url, 'utf8')) as { cases: { seed: string; sealed: string; json: string }[] };
    if (file.cases.length !== PAYLOADS.length) return false;
    for (const [i, c] of file.cases.entries()) {
      if (c.json !== JSON.stringify(PAYLOADS[i])) return false;
      const k = await deriveKeys(b64u.dec(c.seed));
      if (JSON.stringify(await open(k.encKey, c.sealed)) !== c.json) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const files: Record<string, unknown> = { 'keys.json': await keys(), 'decrypt.json': await decrypt(), 'hlc.json': hlc(), 'merge.json': merge() };
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const [name, data] of Object.entries(files)) {
    const text = JSON.stringify(data, null, 2) + '\n';
    const url = new URL(name, DIR);
    if (check && name === 'decrypt.json') {
      // gzip bytes can differ between zlib versions, so check the blobs still open to the same JSON.
      if (!(await decryptStillValid(url))) {
        console.error(`✗ fixtures/sync-vectors/${name} no longer opens to its payloads: run npx tsx scripts/sync-vectors.ts`);
        stale++;
      }
    } else if (check) {
      let cur = '';
      try {
        cur = readFileSync(url, 'utf8');
      } catch {
        /* missing */
      }
      if (cur !== text) {
        console.error(`✗ fixtures/sync-vectors/${name} is out of date: run npx tsx scripts/sync-vectors.ts`);
        stale++;
      }
    } else writeFileSync(url, text);
  }
  if (stale) process.exit(1);
  console.log(check ? '✓ sync vectors are up to date' : `✓ wrote ${Object.keys(files).length} files to fixtures/sync-vectors/`);
}

export { decrypt, hlc, keys, merge };
if (import.meta.url === `file://${process.argv[1]}`) await main();
