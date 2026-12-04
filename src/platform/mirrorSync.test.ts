import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newer } from '../core/hlc';
import { GreenbitDB } from '../db/db';
import { makeMirrorSync, PUSH_DEBOUNCE_MS } from './mirrorSync';
import type { MirrorBridge, MirrorRecord, MirrorTable } from './types';

/** In-memory stand-in for the native SQLite mirror: newest stamp wins, every write gets a seq. */
class MemoryMirror implements MirrorBridge {
  rows = new Map<string, MirrorRecord & { seq: number }>();
  seq = 0;
  private listeners = new Set<() => void>();
  config: unknown = undefined;
  write(r: MirrorRecord) {
    const k = `${r.tbl}/${r.id}`;
    const cur = this.rows.get(k);
    if (cur && !newer(r.hlc, cur.hlc)) return false;
    this.rows.set(k, { ...r, seq: ++this.seq });
    return true;
  }
  async put(records: MirrorRecord[]) {
    records.forEach((r) => this.write(r));
  }
  async index() {
    const out: Partial<Record<MirrorTable, Record<string, string>>> = {};
    for (const r of this.rows.values()) (out[r.tbl] ??= {})[r.id] = r.hlc;
    return out;
  }
  async get(keys: { tbl: MirrorTable; id: string }[]) {
    return keys.map((k) => this.rows.get(`${k.tbl}/${k.id}`)).filter((r): r is MirrorRecord & { seq: number } => !!r).map(({ seq: _s, ...r }) => r);
  }
  async changesSince(since: number) {
    return { seq: this.seq, records: [...this.rows.values()].filter((r) => r.seq > since).map(({ seq: _s, ...r }) => r) };
  }
  onChanged(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  device = '';
  async setDevice(d: string) {
    this.device = d;
  }
  async setSync(c: unknown) {
    this.config = c;
  }
  /** A widget edit: write and notify. */
  widgetWrite(r: MirrorRecord) {
    this.write(r);
    this.listeners.forEach((f) => f());
  }
}

const task = (id: string, hlc: string, title = id) => ({ id, hlc, title, priority: 4, labels: [], reminders: [], order: 1, createdAt: '2026-12-01' });

let db: GreenbitDB;
let n = 0;
beforeEach(() => {
  db = new GreenbitDB(`mirror-test-${++n}`);
});
afterEach(async () => {
  vi.useRealTimers();
  db.close();
});

describe('app ↔ mirror reconcile', () => {
  it('copies whichever side is newer, both ways, without re-stamping', async () => {
    await db.tasks.bulkPut([task('a', '1:0:app', 'app A'), task('b', '5:0:app', 'app B newer'), task('c', '1:0:app', 'only in app')] as never);
    const mirror = new MemoryMirror();
    mirror.write({ tbl: 'tasks', id: 'a', hlc: '3:0:w', rec: task('a', '3:0:w', 'widget A newer') });
    mirror.write({ tbl: 'tasks', id: 'b', hlc: '2:0:w', rec: task('b', '2:0:w', 'widget B older') });
    mirror.write({ tbl: 'tasks', id: 'd', hlc: '2:0:w', rec: task('d', '2:0:w', 'only in mirror') });
    const observed: string[] = [];
    const m = makeMirrorSync(db, mirror, { observe: async (h) => void observed.push(h) });

    expect(await m.reconcile()).toEqual({ pushed: 2, pulled: 2 });
    const byId = Object.fromEntries((await db.tasks.toArray()).map((t) => [t.id, t]));
    expect(byId.a.title).toBe('widget A newer');
    expect(byId.a.hlc).toBe('3:0:w');
    expect(byId.b.title).toBe('app B newer');
    expect(byId.d.title).toBe('only in mirror');
    expect(mirror.rows.get('tasks/b')!.rec.title).toBe('app B newer');
    expect(mirror.rows.get('tasks/c')!.hlc).toBe('1:0:app');
    expect(observed).toEqual(['3:0:w']);
    // Converged: a second reconcile moves nothing.
    expect(await m.reconcile()).toEqual({ pushed: 0, pulled: 0 });
  });

  it('reconciles settings and tombstones', async () => {
    await db.kv.put({ key: 'settings', value: { weekStartsOn: 1 }, hlc: '1:0:app' });
    const mirror = new MemoryMirror();
    mirror.write({ tbl: 'settings', id: 'settings', hlc: '2:0:w', rec: { value: { weekStartsOn: 0 }, hlc: '2:0:w' } });
    await db.tasks.put(task('x', '1:0:app') as never);
    mirror.write({ tbl: 'tasks', id: 'x', hlc: '4:0:w', rec: { ...task('x', '4:0:w'), deletedAt: '2026-12-02T00:00:00Z' } });
    const m = makeMirrorSync(db, mirror, { observe: async () => {} });
    await m.reconcile();
    expect((await db.kv.get('settings'))!.value).toEqual({ weekStartsOn: 0 });
    expect((await db.tasks.get('x'))!.deletedAt).toBe('2026-12-02T00:00:00Z');
  });

  it('pushes app edits after a short debounce, and does not echo records it pulled', async () => {
    const mirror = new MemoryMirror();
    const applied = vi.fn();
    const m = makeMirrorSync(db, mirror, { observe: async () => {}, onApplied: applied });
    const unwatch = m.watch();
    await m.reconcile();
    await db.tasks.put(task('e', '7:0:app', 'typed in app') as never);
    await db.tasks.update('e', { title: 'edited', hlc: '8:0:app' });
    await new Promise((r) => setTimeout(r, PUSH_DEBOUNCE_MS + 50));
    expect(mirror.rows.get('tasks/e')!.rec.title).toBe('edited');

    // A widget writes; the app pulls it and must not push the same record back.
    const put = vi.spyOn(mirror, 'put');
    mirror.write({ tbl: 'tasks', id: 'f', hlc: '9:0:w', rec: task('f', '9:0:w', 'from widget') });
    expect(await m.pullChanges()).toBe(1);
    await new Promise((r) => setTimeout(r, PUSH_DEBOUNCE_MS + 50));
    expect(put).not.toHaveBeenCalled();
    expect(applied).toHaveBeenCalledWith(1);
    expect((await db.tasks.get('f'))!.title).toBe('from widget');
    unwatch();
  });

  it('pulls only what changed since its cursor, and never lets an older mirror copy win', async () => {
    const mirror = new MemoryMirror();
    const m = makeMirrorSync(db, mirror, { observe: async () => {} });
    await db.tasks.put(task('g', '5:0:app', 'app newest') as never);
    await m.reconcile();
    // The mirror somehow has an older version arrive (e.g. a stale native sync): it's ignored on both sides.
    mirror.rows.set('tasks/g', { tbl: 'tasks', id: 'g', hlc: '4:0:w', rec: task('g', '4:0:w', 'older'), seq: ++mirror.seq });
    expect(await m.pullChanges()).toBe(0);
    expect((await db.tasks.get('g'))!.title).toBe('app newest');
    expect(await m.pullChanges()).toBe(0);
  });
});
