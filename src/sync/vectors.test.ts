// @vitest-environment node
/**
 * The shared sync vectors (fixtures/sync-vectors, written by scripts/sync-vectors.ts) checked against
 * the web code and against core.js. The Kotlin sync client is held to the same files
 * (android/sync-core), so if this passes on both sides they read and write the same data.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { decode, encode, receive, tick, type Clock } from '../core/hlc';
import { b64u, deriveKeys, open } from './crypto';
import { mergeStates } from './merge';

const load = (name: string) => JSON.parse(readFileSync(new URL(`../../fixtures/sync-vectors/${name}`, import.meta.url), 'utf8'));
const keys = load('keys.json');
const dec = load('decrypt.json');
const hlc = load('hlc.json');
const merge = load('merge.json');

describe('sync vectors: web code', () => {
  it('keys', async () => {
    for (const c of keys.cases) {
      const k = await deriveKeys(b64u.dec(c.seed));
      expect(k.relayKey).toBe(c.relayKey);
      expect(k.fingerprint).toBe(c.fingerprint);
    }
  });

  it('decrypt', async () => {
    for (const c of dec.cases) {
      const k = await deriveKeys(b64u.dec(c.seed));
      expect(JSON.stringify(await open(k.encKey, c.sealed))).toBe(c.json);
      expect(c.sealed.startsWith(b64u.enc(Uint8Array.from(c.iv.match(/../g).map((h: string) => parseInt(h, 16)))).slice(0, 14))).toBe(true);
    }
  });

  it('hlc', () => {
    for (const run of hlc.runs) {
      let c: Clock = run.start ? decode(run.start) : { ms: 0, counter: 0, device: run.device };
      for (const o of run.ops) {
        c = o.op === 'tick' ? tick(c, o.now) : receive(c, o.remote, o.now);
        expect(encode(c)).toBe(o.expect);
      }
    }
    for (const d of hlc.decode) expect(decode(d.stamp)).toEqual({ ms: d.ms, counter: d.counter, device: d.device });
  });

  it('merge', () => {
    for (const c of merge.cases) expect(JSON.parse(JSON.stringify(mergeStates(c.local, c.remote, merge.now))), c.name).toEqual(c.expect);
  });

  // Written by the Kotlin tests (android/sync-core): blobs sealed by Kotlin must open with the web code.
  const kotlin = new URL('../../fixtures/sync-vectors/kotlin-sealed.json', import.meta.url);
  it.runIf(existsSync(kotlin))('blobs sealed by the Kotlin client open in the web code', async () => {
    const file = JSON.parse(readFileSync(kotlin, 'utf8'));
    expect(file.cases.length).toBeGreaterThan(0);
    for (const c of file.cases) {
      const k = await deriveKeys(b64u.dec(c.seed));
      expect(JSON.stringify(await open(k.encKey, c.sealed))).toBe(c.json);
    }
  });
});

describe('sync vectors: core.js', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'core-')), 'core.js');
  execFileSync(process.execPath, ['core-bundle/build.mjs', '--out', out]);
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(out, 'utf8'), ctx);
  const core = vm.runInContext('GreenbitCore', ctx) as { call(n: string, a: string): string };
  const call = (n: string, ...args: unknown[]) => {
    const r = JSON.parse(core.call(n, JSON.stringify(args)));
    if (r.error) throw new Error(r.error);
    return r.ok;
  };

  it('merge gives exactly the web result', () => {
    for (const c of merge.cases) expect(call('merge', c.local, c.remote, merge.now), c.name).toEqual(c.expect);
  });

  it('hlc steps give exactly the web stamps', () => {
    for (const run of hlc.runs) {
      let last: string | null = run.start;
      for (const o of run.ops) {
        last = o.op === 'tick' ? call('hlcTick', last, run.device, o.now) : call('hlcReceive', last, run.device, o.remote, o.now);
        expect(last).toBe(o.expect);
      }
    }
  });
});
