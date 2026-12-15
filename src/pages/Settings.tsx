import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ModulePicker } from '../components/ModulePicker';
import { modulesOf } from '../core/modules';
import { buildExport, exportFileName, validateImport, type BackupFile } from '../core/backup';
import { useGardenData } from '../db/hooks';
import { repo } from '../db/repo';
import { AUTHOR, LogoMark } from '../components/Logo';
import { Sheet } from '../components/Sheet';
import { formatLong } from '../components/format';
import { useUI } from '../store/ui';
import { SyncPanel } from '../components/SyncPanel';
import { ReportBugLink, REPO_URL } from '../components/ReportBug';
import { useSync } from '../sync/engine';
import { setQuoteHidden, useQuoteHidden } from '../components/QuoteCard';
import { notificationPermission, requestNotifications, sendTestNotification, type PermissionState } from '../reminders/scheduler';

async function shareOrDownload(file: BackupFile, name: string) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const f = new File([blob], name, { type: 'application/json' });
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mobile && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f], title: 'Greenbit backup' });
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ERASE_PHRASE = 'erase all my data';
/** Exact phrase, ignoring case and surrounding or repeated spaces. */
export const matchesErasePhrase = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase() === ERASE_PHRASE;

function EraseAllSheet({ open, summary, onClose }: { open: boolean; summary: string; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const showToast = useUI((s) => s.showToast);
  const syncing = useSync((s) => s.enabled);
  const ok = matchesErasePhrase(typed);
  const close = () => {
    setTyped('');
    onClose();
  };
  return (
    <Sheet open={open} title="Erase all data?" onClose={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok || busy) return;
          setBusy(true);
          void repo
            .resetAll()
            .then(() => showToast('All data erased'))
            .finally(() => {
              setBusy(false);
              close();
            });
        }}
      >
        <p style={{ margin: 0 }}>
          This permanently deletes every task, note, project and habit{summary}, plus your settings, from this device.
          {syncing ? ' Sync is on, so they are erased on your other devices in the chain too.' : ''} It can’t be undone, so export a backup first if you might want them back.
        </p>
        <label className="field">
          <span>
            To confirm, type <strong>{ERASE_PHRASE}</strong>
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={ERASE_PHRASE} aria-label={`Type ${ERASE_PHRASE} to confirm`} />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="btn danger" disabled={!ok || busy}>
            {busy ? 'Erasing…' : 'Erase everything'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/** `embedded`: shown inside the phone Browse screen's settings panel, which has its own heading. */
export default function Settings({ embedded = false }: { embedded?: boolean }) {
  const { hash } = useLocation();
  const [erasing, setErasing] = useState(false);
  const quoteHidden = useQuoteHidden();
  // Links like /settings#sync land on that section.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);
  const { settings, habits, entries } = useGardenData();
  const today = useUI((s) => s.today);
  const showToast = useUI((s) => s.showToast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [importError, setImportError] = useState('');
  const archived = habits.filter((h) => h.archivedAt);
  const [perm, setPerm] = useState<PermissionState>(notificationPermission());
  const installed = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
  const ios = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

  const doExport = async () => {
    const snap = await repo.snapshot();
    try {
      await shareOrDownload(buildExport(snap.settings, snap), exportFileName(today));
      await repo.updateSettings({ lastExportAt: new Date().toISOString() });
      showToast('Backup exported');
    } catch {
      /* user cancelled share */
    }
  };

  const onFile = async (file: File | undefined) => {
    setImportError('');
    if (!file) return;
    const r = validateImport(await file.text());
    if (fileRef.current) fileRef.current.value = '';
    if (!r.ok) return setImportError(r.error);
    setPending(r.data);
  };

  const apply = async (mode: 'merge' | 'replace') => {
    if (!pending) return;
    if (mode === 'replace' && !window.confirm('Replace everything on this device with the backup? Current habits and entries will be erased.')) return;
    try {
      await repo.importData(pending, mode);
      showToast(mode === 'merge' ? 'Backup merged' : 'Backup restored');
      setPending(null);
    } catch (e) {
      setImportError(`Import failed and nothing was changed: ${(e as Error).message}`);
      setPending(null);
    }
  };

  return (
    <div className="page stack">
      {!embedded && <h1>Settings</h1>}

      <section className="card stack" id="features" aria-labelledby="features-title">
        <div>
          <h2 id="features-title" style={{ margin: 0 }}>Features</h2>
          <p className="muted small">Turn off the parts of Greenbit you don't use. Nothing is deleted; turn them back on any time.</p>
        </div>
        <ModulePicker value={modulesOf(settings)} onChange={(modules) => void repo.updateSettings({ modules, modulesChosenAt: settings.modulesChosenAt ?? new Date().toISOString() })} />
      </section>

      <section className="card stack">
        <h2>Preferences</h2>
        <div className="field">
          <span className="label">Week starts on</span>
          <div className="segmented" role="group" aria-label="Week starts on">
            <button aria-pressed={settings.weekStartsOn === 1} onClick={() => void repo.updateSettings({ weekStartsOn: 1 })}>Monday</button>
            <button aria-pressed={settings.weekStartsOn === 0} onClick={() => void repo.updateSettings({ weekStartsOn: 0 })}>Sunday</button>
          </div>
        </div>
        <div className="field">
          <span className="label">Calendar default</span>
          <div className="segmented" role="group" aria-label="Calendar default">
            <button aria-pressed={settings.calendarMode === 'per-habit'} onClick={() => void repo.updateSettings({ calendarMode: 'per-habit' })}>Per habit</button>
            <button aria-pressed={settings.calendarMode === 'combined'} onClick={() => void repo.updateSettings({ calendarMode: 'combined' })}>Combined</button>
          </div>
        </div>
      </section>

      <section className="card stack" id="sync">
        <h2 style={{ margin: 0 }}>Sync</h2>
        <SyncPanel />
      </section>

      <section className="card stack" id="reminders">
        <h2>Reminders</h2>
        <p className="muted">
          Task reminders show as notifications on this device{' '}
          <strong>while Greenbit is open or running in a background tab</strong>. Greenbit has no server, so it can’t wake a closed browser. Reminders that come due while it’s closed appear as soon as you open it again.
        </p>
        {ios && !installed && <p className="banner small">On iPhone and iPad, notifications only work after you add Greenbit to your Home Screen (Share → Add to Home Screen).</p>}
        <div className="row">
          <span>
            Notifications: <strong>{{ granted: 'On', denied: 'Blocked', default: 'Not set up', unsupported: 'Not supported here' }[perm]}</strong>
          </span>
          <span className="spacer" />
          {perm === 'default' && (
            <button className="btn primary" onClick={async () => setPerm(await requestNotifications())}>
              Turn on notifications
            </button>
          )}
          {perm === 'granted' && (
            <button className="btn" onClick={() => void sendTestNotification()}>
              Send a test
            </button>
          )}
        </div>
        {perm === 'denied' && <p className="muted small">Your browser is blocking notifications for this site. Allow them in the browser’s site settings, then reload. Reminders will still show inside Greenbit.</p>}
      </section>

      <section className="card stack" id="backup">
        <h2>Backup</h2>
        <p className="muted">
          Greenbit keeps your tasks, notes and habits on this device, with no accounts. Browsers (especially iOS Safari) can clear site data, so export a backup now and then.
          {settings.lastExportAt ? ` Last export: ${formatLong(settings.lastExportAt.slice(0, 10))}.` : ' You haven’t exported yet.'}
        </p>
        <div className="row">
          <button className="btn primary" onClick={() => void doExport()}>Export backup</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Import backup…</button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>
        {importError && <p role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>{importError}</p>}
      </section>

      {archived.length > 0 && (
        <section className="card">
          <h2>Archived habits</h2>
          <ul className="entry-list">
            {archived.map((h) => (
              <li key={h.id}>
                <Link to={`/habits/${h.id}`}>{h.name}</Link>
                <span className="spacer" />
                <button className="btn small" onClick={() => void repo.restoreHabit(h.id)}>Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card stack">
        <h2>Danger zone</h2>
        <p className="muted">Erase all tasks, notes, habits and settings from this device.</p>
        <div>
          <button className="btn danger" onClick={() => setErasing(true)}>
            Reset all data
          </button>
        </div>
      </section>

      <EraseAllSheet open={erasing} summary={entries.length ? ` (including ${entries.length} habit ${entries.length === 1 ? 'entry' : 'entries'})` : ''} onClose={() => setErasing(false)} />

      <section className="card stack" aria-labelledby="about">
        <div className="row" style={{ gap: 12 }}>
          <LogoMark size={48} />
          <div>
            <h2 id="about" style={{ margin: 0 }}>About Greenbit</h2>
            <span className="muted small">Version {__APP_VERSION__}</span>
          </div>
        </div>
        <p>
          Greenbit is a local-first home for your tasks, notes and habits. Every habit is a plant that grows with small, steady effort. Works fully offline, with no tracking and no accounts.
        </p>
        <p>
          Designed and built by{' '}
          <a href={AUTHOR.url} target="_blank" rel="noopener noreferrer">
            {AUTHOR.name}
          </a>
          . See more work at <a href={AUTHOR.url} target="_blank" rel="noopener noreferrer">amir-ali.me</a>.
        </p>
        <label className="row" style={{ gap: 10 }}>
          <input type="checkbox" checked={quoteHidden === false} disabled={quoteHidden === undefined} onChange={(e) => void setQuoteHidden(!e.target.checked)} />
          <span>Show the daily quote in the Garden</span>
        </label>
        <p className="muted small">
          Free and open source under the{' '}
          <a href={`${REPO_URL}/blob/HEAD/LICENSE`} target="_blank" rel="noopener noreferrer">GNU AGPL v3.0</a>.
        </p>
        <p className="muted small">Daily quotes come from public-domain translations of classic works, each with a named source.</p>
        <div className="row">
          <ReportBugLink className="btn">🐞 Report a bug</ReportBugLink>
          <a className="btn ghost" href={REPO_URL} target="_blank" rel="noopener noreferrer">Source on GitHub</a>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Reporting opens a pre-filled issue on GitHub with technical details only (app version, browser, screen size, whether sync and notifications are on). None of your tasks, notes or habits are included, and nothing is sent until you submit it.
        </p>
      </section>

      <section className="card stack" id="privacy">
        <h2 style={{ margin: 0 }}>Privacy</h2>
        <ul className="privacy-list">
          <li><strong>No analytics, no tracking.</strong> Greenbit collects no analytics, telemetry or usage data, shows no ads, and uses no cookies or third-party trackers.</li>
          <li><strong>Your data stays on your devices.</strong> Tasks, notes and habits are stored in this browser. There’s no account and nothing to sign up for.</li>
          <li><strong>Sync is end-to-end encrypted.</strong> If you turn it on, your data is encrypted on this device before upload. The relay stores only ciphertext it can’t read, and only your sync code can unlock it.</li>
          <li><strong>Nothing leaves without you.</strong> No crash reports or diagnostics are sent automatically. Bug reports are only what you choose to submit on GitHub.</li>
          <li className="muted">Like any website, the host (Vercel) keeps standard short-lived request logs, such as IP address and time, to serve the site and the sync relay.</li>
        </ul>
      </section>

      <Sheet open={!!pending} title="Import backup" onClose={() => setPending(null)}>
        {pending && (
          <div className="stack">
            <p>
              This backup contains <strong>{pending.tasks.length.toLocaleString()} tasks</strong>, <strong>{pending.projects.length} projects</strong>, <strong>{pending.notes.length} notes</strong>, <strong>{pending.habits.length} habits</strong> and <strong>{pending.entries.length.toLocaleString()} habit entries</strong>, exported {formatLong(pending.exportedAt.slice(0, 10))}.
            </p>
            <p className="muted small">
              <strong>Merge</strong> adds anything missing and keeps the most recently edited version of anything in both. <strong>Replace</strong> erases this device first.
            </p>
            <div className="row">
              <button className="btn primary" onClick={() => void apply('merge')}>Merge</button>
              <button className="btn danger" onClick={() => void apply('replace')}>Replace</button>
              <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
