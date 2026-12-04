/**
 * Keeps the app's Dexie data and the Android mirror in step (plan §3.3).
 *
 * - On start and on resume: full reconcile both ways by comparing id → hlc maps.
 * - While open: Dexie hooks queue changed ids; they're pushed to the mirror ~500 ms later.
 *   This covers local edits and changes applied by the JS sync engine.
 * - When a widget, popup or native sync writes to the mirror, the native side emits
 *   `mirrorChanged` and the app pulls everything after its seq cursor.
 *
 * Records are copied as they are, never re-stamped; each side keeps the newer stamp.
 */
import { newer } from '../core/hlc';
import { SYNCED } from '../core/synced';
import type { GreenbitDB } from '../db/db';
import type { MirrorBridge, MirrorRecord, MirrorTable } from './types';

const SEQ = 'mirror:seq';
const SETTINGS_ID = 'settings';
export const PUSH_DEBOUNCE_MS = 500;

type Index = Partial<Record<MirrorTable, Record<string, string>>>;

export interface MirrorSyncOptions {
  /** Move the app's clock past a stamp that arrived from the mirror (repo.observe). */
  observe(hlc: string): Promise<void>;
  /** This device's id, passed to the mirror so native edits get their own `<id>-w` stamps. */
  deviceId?(): Promise<string>;
  /** Called after records from the mirror were stored in the app, e.g. to start a JS sync. */
  onApplied?(count: number): void;
}

export function makeMirrorSync(db: GreenbitDB, mirror: MirrorBridge, opts: MirrorSyncOptions) {
  const queued = new Map<MirrorTable, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Set while the app stores records that came from the mirror, so the hooks don't echo them back. */
  let applying = false;
  let busy: Promise<unknown> = Promise.resolve();
  /** Run one step at a time: a reconcile, a push and a pull never interleave. */
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = busy.then(fn, fn);
    busy = p.catch(() => undefined);
    return p;
  };

  async function localIndex(): Promise<Index> {
    const out: Index = {};
    for (const t of SYNCED) {
      const m: Record<string, string> = {};
      await db.table(t).each((r: { id: string; hlc?: string }) => (m[r.id] = r.hlc ?? ''));
      out[t] = m;
    }
    const s = await db.kv.get(SETTINGS_ID);
    out.settings = s ? { [SETTINGS_ID]: s.hlc ?? '' } : {};
    return out;
  }

  async function readLocal(tbl: MirrorTable, ids: string[]): Promise<MirrorRecord[]> {
    if (tbl === 'settings') {
      const s = await db.kv.get(SETTINGS_ID);
      return s ? [{ tbl, id: SETTINGS_ID, hlc: s.hlc ?? '', rec: { value: s.value, hlc: s.hlc } }] : [];
    }
    const rows = (await db.table(tbl).bulkGet(ids)) as ({ id: string; hlc?: string } | undefined)[];
    return rows.filter((r): r is { id: string; hlc?: string } => !!r).map((r) => ({ tbl, id: r.id, hlc: r.hlc ?? '', rec: r as Record<string, unknown> }));
  }

  /** Store mirror records in the app where they're newer. Returns how many were stored. */
  async function apply(records: MirrorRecord[]): Promise<number> {
    if (!records.length) return 0;
    let stored = 0;
    let max = '';
    applying = true;
    try {
      await db.transaction('rw', [...SYNCED.map((t) => db.table(t)), db.kv], async () => {
        for (const r of records) {
          if (r.tbl === 'settings') {
            const cur = await db.kv.get(SETTINGS_ID);
            if (cur && !newer(r.hlc, cur.hlc)) continue;
            await db.kv.put({ key: SETTINGS_ID, value: (r.rec as { value: unknown }).value, hlc: r.hlc });
          } else {
            if (!(SYNCED as readonly string[]).includes(r.tbl)) continue;
            const cur = (await db.table(r.tbl).get(r.id)) as { hlc?: string } | undefined;
            if (cur && !newer(r.hlc, cur.hlc)) continue;
            await db.table(r.tbl).put({ ...r.rec, id: r.id, hlc: r.hlc });
          }
          stored++;
          if (r.hlc > max) max = r.hlc;
        }
      });
    } finally {
      applying = false;
    }
    if (max) await opts.observe(max);
    if (stored) opts.onApplied?.(stored);
    return stored;
  }

  /** Full two-way reconcile. Returns { pushed, pulled }. */
  const reconcile = () =>
    serial(async () => {
      const [mine, theirs] = await Promise.all([localIndex(), mirror.index()]);
      const push: MirrorRecord[] = [];
      const pull: { tbl: MirrorTable; id: string }[] = [];
      for (const tbl of [...SYNCED, 'settings'] as MirrorTable[]) {
        const a = mine[tbl] ?? {};
        const b = theirs[tbl] ?? {};
        const up = Object.keys(a).filter((id) => !(id in b) || newer(a[id], b[id]));
        push.push(...(await readLocal(tbl, up)));
        for (const id of Object.keys(b)) if (!(id in a) || newer(b[id], a[id])) pull.push({ tbl, id });
      }
      // Read the cursor before pulling, so anything written meanwhile is fetched by the next pull.
      const { seq } = await mirror.changesSince(Number.MAX_SAFE_INTEGER);
      await mirror.put(push);
      const pulled = await apply(await mirror.get(pull));
      await db.local.put({ key: SEQ, value: seq });
      return { pushed: push.length, pulled };
    });

  /** Pull what widgets, popups or native sync wrote since the last pull. */
  const pullChanges = () =>
    serial(async () => {
      const since = ((await db.local.get(SEQ))?.value as number | undefined) ?? 0;
      const { seq, records } = await mirror.changesSince(since);
      const n = await apply(records);
      await db.local.put({ key: SEQ, value: seq });
      return n;
    });

  const flush = () =>
    serial(async () => {
      timer = undefined;
      const batch = [...queued.entries()];
      queued.clear();
      const out: MirrorRecord[] = [];
      for (const [tbl, ids] of batch) out.push(...(await readLocal(tbl, [...ids])));
      await mirror.put(out);
      return out.length;
    });

  function queue(tbl: MirrorTable, id: string) {
    if (applying) return;
    let s = queued.get(tbl);
    if (!s) queued.set(tbl, (s = new Set()));
    s.add(id);
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), PUSH_DEBOUNCE_MS);
  }

  /** Watch the app's synced tables. Returns a function that stops watching. */
  function watch(): () => void {
    const offs: (() => void)[] = [];
    for (const t of SYNCED) {
      const table = db.table(t);
      const onCreate = (_pk: unknown, obj: { id: string }) => queue(t, obj.id);
      const onUpdate = (_mods: unknown, pk: unknown) => queue(t, String(pk));
      table.hook('creating', onCreate);
      table.hook('updating', onUpdate);
      offs.push(() => {
        table.hook('creating').unsubscribe(onCreate);
        table.hook('updating').unsubscribe(onUpdate);
      });
    }
    const onKvCreate = (_pk: unknown, obj: { key: string }) => void (obj.key === SETTINGS_ID && queue('settings', SETTINGS_ID));
    const onKvUpdate = (_mods: unknown, pk: unknown) => void (pk === SETTINGS_ID && queue('settings', SETTINGS_ID));
    db.kv.hook('creating', onKvCreate);
    db.kv.hook('updating', onKvUpdate);
    offs.push(() => {
      db.kv.hook('creating').unsubscribe(onKvCreate);
      db.kv.hook('updating').unsubscribe(onKvUpdate);
    });
    return () => offs.forEach((f) => f());
  }

  return { reconcile, pullChanges, flush, watch, apply, localIndex };
}

/** Wire the mirror into the running app (Android only). */
export function startMirrorSync(db: GreenbitDB, mirror: MirrorBridge, opts: MirrorSyncOptions): () => void {
  const m = makeMirrorSync(db, mirror, opts);
  const unwatch = m.watch();
  const reconcile = () => void m.reconcile().catch((e) => console.warn('mirror reconcile failed', e));
  if (opts.deviceId)
    void opts
      .deviceId()
      .then((id) => mirror.setDevice(id))
      .catch((e) => console.warn('mirror setDevice failed', e))
      .finally(reconcile);
  else reconcile();
  const onVisible = () => (document.visibilityState === 'visible' ? reconcile() : void m.flush());
  document.addEventListener('visibilitychange', onVisible);
  const off = mirror.onChanged(() => void m.pullChanges().catch((e) => console.warn('mirror pull failed', e)));
  return () => {
    unwatch();
    off();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
