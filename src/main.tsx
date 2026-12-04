import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { router } from './App';
import { db } from './db/db';
import { repo } from './db/repo';
import { platform } from './platform';
import { startMirrorSync } from './platform/mirrorSync';
import { startReminderScheduler } from './reminders/scheduler';
import { startSyncEngine, syncNow, useSync } from './sync/engine';
import { useUI } from './store/ui';
import { startWriteWatch } from './db/pending';
import './styles/global.css';

// Ask the browser not to evict our IndexedDB data. Export is still the safety net.
void navigator.storage?.persist?.().catch(() => undefined);

// With autoUpdate, a new service worker reloads the page; tell the user afterwards.
try {
  if (sessionStorage.getItem('gb-updated')) {
    sessionStorage.removeItem('gb-updated');
    window.setTimeout(() => useUI.getState().showToast('Greenbit was updated to the latest version'), 500);
  }
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (navigator.serviceWorker.controller) sessionStorage.setItem('gb-updated', '1');
  });
} catch {
  /* storage unavailable */
}

startWriteWatch();
// On Android, reminders are scheduled natively from the mirror, so they fire with the app closed.
if (!platform.native) startReminderScheduler();
startSyncEngine();
platform.init((path) => void router.navigate(path));
if (platform.mirror)
  startMirrorSync(db, platform.mirror, {
    observe: (hlc) => repo.observe(hlc),
    deviceId: () => repo.deviceId(),
    // Widget edits reach other devices through whichever sync runs first: this one or the native one.
    onApplied: () => useSync.getState().enabled && void syncNow(),
  });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
