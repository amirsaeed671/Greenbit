import type { SyncedTable } from '../core/synced';

/** A synced record as it travels between the app (Dexie) and the Android mirror. `settings` is the kv settings row. */
export type MirrorTable = SyncedTable | 'settings';
export interface MirrorRecord {
  tbl: MirrorTable;
  id: string;
  hlc: string;
  /** The record exactly as stored (the same JSON shape the relay stores). */
  rec: Record<string, unknown>;
}

/** What the native side needs to sync on its own: the chain seed and this device's identity. */
export interface NativeSyncConfig {
  seed: string; // base64url
  deviceId: string;
  deviceName: string;
  relayUrl: string;
}

/**
 * The Android side's copy of the synced data (see docs/android.md). Widgets and popups write to it
 * while the app is closed; the app reconciles with it on start and resume, and pushes its own changes.
 */
export interface MirrorBridge {
  /** Store records the app has; the mirror keeps whichever stamp is newer. */
  put(records: MirrorRecord[]): Promise<void>;
  /** id → hlc for every record the mirror holds, per table (tombstones included). */
  index(): Promise<Partial<Record<MirrorTable, Record<string, string>>>>;
  get(keys: { tbl: MirrorTable; id: string }[]): Promise<MirrorRecord[]>;
  /** Records written to the mirror after `seq` (by widgets, popups or native sync), and the latest seq. */
  changesSince(seq: number): Promise<{ seq: number; records: MirrorRecord[] }>;
  /** Fired when a widget, popup or native sync writes while the app is open. */
  onChanged(cb: () => void): () => void;
  /** The app's device id; native edits are stamped `<id>-w`. */
  setDevice(deviceId: string): Promise<void>;
  /** Hand the sync chain to the native side (null: this device left sync). */
  setSync(config: NativeSyncConfig | null): Promise<void>;
}

export type PermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export interface NotificationsBridge {
  permission(): PermissionState;
  request(): Promise<PermissionState>;
  test(): Promise<boolean>;
}

export interface Platform {
  /** Running inside the Android app (Capacitor). */
  native: boolean;
  /** The sync relay endpoint. */
  relayUrl(): string;
  /** Origin used for links shared with other devices (sync links). */
  publicOrigin(): string;
  /** The Android mirror; null on the web. */
  mirror: MirrorBridge | null;
  /** Native notifications (Android); null on the web, where the browser API is used. */
  notifications: NotificationsBridge | null;
  /** Start platform glue (back button, deep links, status bar). No-op on the web. */
  init(navigate: (path: string) => void): void;
}

export const PUBLIC_ORIGIN = 'https://greenbit-six.vercel.app';
export const RELAY_OVERRIDE_KEY = 'gb-relay-url';

/** A relay URL set under Settings → Sync → Advanced, if any (device-local). */
export function relayOverride(): string | null {
  try {
    return localStorage.getItem(RELAY_OVERRIDE_KEY) || null;
  } catch {
    return null;
  }
}

export function setRelayOverride(url: string | null) {
  try {
    if (url && url.trim()) localStorage.setItem(RELAY_OVERRIDE_KEY, url.trim());
    else localStorage.removeItem(RELAY_OVERRIDE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Accepts only https URLs (or http on localhost, for development). */
export function isValidRelayUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/.test(u.hostname));
  } catch {
    return false;
  }
}
