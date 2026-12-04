/** Tables whose records sync between devices. Kept free of Dexie so merge logic can be bundled on its own (core.js). */
export const SYNCED = ['habits', 'entries', 'projects', 'labels', 'tasks', 'notes', 'goals'] as const;
export type SyncedTable = (typeof SYNCED)[number];
