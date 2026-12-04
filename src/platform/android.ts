import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { PUBLIC_ORIGIN, relayOverride, type MirrorBridge, type MirrorRecord, type NativeSyncConfig, type PermissionState, type Platform } from './types';

/** Native half: android/app/src/main/java/me/amirali/greenbit/bridge/GreenbitPlugin.kt */
interface GreenbitNative {
  mirrorPut(o: { records: MirrorRecord[] }): Promise<void>;
  mirrorIndex(): Promise<{ index: Partial<Record<string, Record<string, string>>> }>;
  mirrorGet(o: { keys: { tbl: string; id: string }[] }): Promise<{ records: MirrorRecord[] }>;
  mirrorChanges(o: { since: number }): Promise<{ seq: number; records: MirrorRecord[] }>;
  setSync(o: { config: NativeSyncConfig | null }): Promise<void>;
  setDevice(o: { deviceId: string }): Promise<void>;
  notificationPermission(): Promise<{ state: PermissionState }>;
  requestNotifications(): Promise<{ state: PermissionState }>;
  testNotification(): Promise<{ shown: boolean }>;
  addListener(event: 'mirrorChanged', cb: () => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<GreenbitNative>('Greenbit');

const mirror: MirrorBridge = {
  put: (records) => (records.length ? Native.mirrorPut({ records }) : Promise.resolve()),
  index: async () => (await Native.mirrorIndex()).index as Awaited<ReturnType<MirrorBridge['index']>>,
  get: async (keys) => (keys.length ? (await Native.mirrorGet({ keys })).records : []),
  changesSince: (since) => Native.mirrorChanges({ since }),
  onChanged(cb) {
    const h = Native.addListener('mirrorChanged', cb);
    return () => void h.then((x) => x.remove());
  },
  setSync: (config) => Native.setSync({ config }),
  setDevice: (deviceId) => Native.setDevice({ deviceId }),
};

let perm: PermissionState = 'default';
void Native.notificationPermission()
  .then((r) => (perm = r.state))
  .catch(() => undefined);

/** Closes the top-most open sheet, if any. Returns false when nothing was open. */
function closeSheet(): boolean {
  const open = document.querySelectorAll('[role="dialog"]');
  if (!open.length) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

/** greenbit://notes/<id> and https://greenbit-six.vercel.app/<path> both open <path> in the app. */
export function routeFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol === 'greenbit:') return `/${u.host}${u.pathname}`.replace(/\/+$/, '') + u.hash;
    if (u.origin === PUBLIC_ORIGIN) return u.pathname + u.hash;
  } catch {
    /* not a URL */
  }
  return null;
}

export const platform: Platform = {
  native: true,
  relayUrl: () => relayOverride() ?? `${PUBLIC_ORIGIN}/api/sync`,
  publicOrigin: () => PUBLIC_ORIGIN,
  mirror: Capacitor.isPluginAvailable('Greenbit') ? mirror : null,
  notifications: {
    permission: () => perm,
    request: async () => (perm = (await Native.requestNotifications()).state),
    test: async () => (await Native.testNotification()).shown,
  },
  init(navigate) {
    void App.addListener('backButton', ({ canGoBack }) => {
      if (closeSheet()) return;
      if (canGoBack || history.length > 1) history.back();
      else void App.exitApp();
    });
    void App.addListener('appUrlOpen', ({ url }) => {
      const path = routeFromUrl(url);
      // A sync link keeps its secret in the fragment, which the /sync page reads from location.hash.
      if (path) navigate(path);
    });
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const paint = () => void StatusBar.setStyle({ style: dark.matches ? Style.Dark : Style.Light }).catch(() => undefined);
    paint();
    dark.addEventListener('change', paint);
    // External links open in the system browser, never inside the app's WebView.
    document.addEventListener('click', (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || !/^https?:/.test(a.href) || new URL(a.href).origin === location.origin) return;
      e.preventDefault();
      window.open(a.href, '_system');
    });
  },
};
