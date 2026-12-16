import { Conflict, type BlobStore } from './relay.js';

/**
 * Moves sync chains from an old store to a new one as they're used, with no downtime and no
 * one-off copy: the new store is the source of truth, and a chain it doesn't have yet is
 * read from the old store and copied in on first touch.
 *
 * - read: not in the new store → look in the old one; if there, copy it over (create-only, so
 *   two devices racing to migrate the same chain end up with one copy) and return the new copy.
 * - create-only write (a client that saw the chain as empty): refused with a conflict while the
 *   old store still has that chain, so the client pulls (which migrates it) and merges first.
 * - remove: from both, so a deleted chain can't come back from the old store.
 * The old store is never written to; it can be retired once every chain has moved.
 */
export function migratingStore(next: BlobStore, old: BlobStore): BlobStore {
  async function migrate(path: string) {
    const legacy = await old.read(path);
    if (!legacy || legacy === 'not-modified') return null;
    try {
      await next.write(path, legacy.text, null);
    } catch (e) {
      if (!(e instanceof Conflict)) throw e; // someone else migrated it first: fine
    }
    const now = await next.read(path);
    return now === 'not-modified' ? null : now;
  }

  return {
    async read(path, ifNoneMatch) {
      const r = await next.read(path, ifNoneMatch);
      if (r !== null) return r;
      return migrate(path);
    },
    async write(path, text, ifMatch) {
      if (ifMatch === null && (await next.read(path)) === null) {
        const legacy = await old.read(path);
        if (legacy && legacy !== 'not-modified') throw new Conflict(undefined);
      }
      return next.write(path, text, ifMatch);
    },
    async remove(path) {
      await next.remove(path);
      await old.remove(path);
    },
  };
}
