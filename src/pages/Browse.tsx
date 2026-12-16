import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { lazy, Suspense, useCallback, useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ProjectLinks, SyncBadge } from '../components/Layout';
import { IconInbox, IconLeft, IconSettings, IconTarget } from '../components/Icons';
import { Credit } from '../components/Logo';
import { isOpen } from '../core/tasks';
import { useModules, useTaskData } from '../db/hooks';
import { useSync } from '../sync/engine';

const Settings = lazy(() => import('./Settings'));

const cls = ({ isActive }: { isActive: boolean }) => `side-link${isActive ? ' active' : ''}`;

/** The phone's settings: a full-screen panel sliding in from the right. Open while the URL hash is #settings, so Back closes it. */
function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>('button')?.focus(), 50);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.sheet')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          className="settings-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          initial={reduce ? { opacity: 0 } : { x: '100%' }}
          animate={reduce ? { opacity: 1 } : { x: 0 }}
          exit={reduce ? { opacity: 0 } : { x: '100%', transition: { duration: 0.18, ease: 'easeIn' } }}
          transition={{ type: 'tween', duration: 0.24, ease: 'easeOut' }}
        >
          <header className="settings-panel-head">
            <button className="btn ghost icon-btn" onClick={onClose} aria-label="Back">
              <IconLeft width={24} height={24} />
            </button>
            <h1>Settings</h1>
          </header>
          <div className="settings-panel-body">
            <Suspense fallback={<p className="muted">Loading…</p>}>
              <Settings embedded />
            </Suspense>
            <Credit />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The phone's Browse tab: the few places the bottom bar doesn't reach, with settings behind the gear. */
export default function Browse() {
  const { tasks } = useTaskData();
  const location = useLocation();
  const navigate = useNavigate();
  const on = useModules();
  const syncOn = useSync((st) => st.enabled);
  const open = location.hash === '#settings';
  const inbox = tasks.filter((t) => isOpen(t) && !t.projectId).length || '';
  const close = useCallback(() => {
    // Opened from here: step back so the history stays clean. Landed on #settings directly: just drop the hash.
    if ((location.state as { settings?: boolean } | null)?.settings) navigate(-1);
    else navigate('/browse', { replace: true });
  }, [location.state, navigate]);
  return (
    <div className="page stack">
      <div className="page-head browse-head">
        <h1>Browse</h1>
        <button className="btn ghost icon-btn" aria-label="Settings" aria-haspopup="dialog" aria-expanded={open} onClick={() => navigate('#settings', { state: { settings: true } })}>
          <IconSettings width={24} height={24} />
        </button>
      </div>
      {on.tasks || on.notes ? (
        <nav className="card browse-list" aria-label="Browse">
          {on.tasks && (
            <>
              <NavLink to="/inbox" className={cls}><IconInbox /> <span>Inbox</span><em>{inbox}</em></NavLink>
              <NavLink to="/goals" className={cls}><IconTarget /> <span>Goals</span></NavLink>
            </>
          )}
          {(on.tasks || on.notes) && <ProjectLinks />}
        </nav>
      ) : (
        <p className="muted">Your habits live in the Habits tab. Settings are behind the gear.</p>
      )}
      {syncOn && (
        // Its own labelled section, so the status never reads as a project in the list above.
        <section className="card browse-list" aria-labelledby="browse-sync">
          <div className="side-group"><span id="browse-sync">Sync</span></div>
          <SyncBadge />
        </section>
      )}
      <SettingsPanel open={open} onClose={close} />
    </div>
  );
}
