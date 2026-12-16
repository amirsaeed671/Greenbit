import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isOpen } from '../core/tasks';
import { colorHex, PROJECT_COLORS } from '../data/colors';
import { homePath, moduleOfPath, type ModuleId } from '../core/modules';
import { useModules, useTaskData } from '../db/hooks';
import { taskRepo } from '../db/taskRepo';
import { useUI } from '../store/ui';
import { Celebration } from './Celebration';
import { IconBrowse, IconCalendar, IconChart, IconGarden, IconInbox, IconNotes, IconPlus, IconSettings, IconSun, IconTarget, IconToday, IconUpcoming } from './Icons';
import { Credit, LogoMark } from './Logo';
import { Sheet } from './Sheet';
import { QuickAdd } from './tasks/QuickAdd';
import { Toasts } from './Toasts';
import { useSync } from '../sync/engine';
import { SyncAlert } from './SyncAlert';
import { StorageAlert } from './StorageAlert';
import { IconBug, IconSync } from './Icons';
import { ReportBugLink } from './ReportBug';
import { Welcome } from './Welcome';

const MOBILE_TABS: { to: string; label: string; Icon: typeof IconToday; end?: boolean; module: ModuleId }[] = [
  { to: '/', label: 'Today', Icon: IconToday, end: true, module: 'tasks' },
  { to: '/upcoming', label: 'Upcoming', Icon: IconUpcoming, module: 'tasks' },
  { to: '/notes', label: 'Notes', Icon: IconNotes, module: 'notes' },
  { to: '/habits', label: 'Habits', Icon: IconGarden, module: 'habits' },
];

const HABIT_TABS = [
  { to: '/habits', label: 'Garden', Icon: IconGarden, end: true },
  { to: '/habits/calendar', label: 'Calendar', Icon: IconCalendar },
  { to: '/habits/insights', label: 'Insights', Icon: IconChart },
  { to: '/habits/progress', label: 'Progress', Icon: IconSun },
];

const cls = ({ isActive }: { isActive: boolean }) => `side-link${isActive ? ' active' : ''}`;

export function HabitsSubnav() {
  return (
    <nav className="subnav" aria-label="Habits">
      {HABIT_TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => (isActive ? 'active' : '')}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

function NewProject({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>('blue');
  const navigate = useNavigate();
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        const p = await taskRepo.addProject(name, color);
        onDone();
        navigate(`/projects/${p.id}`);
      }}
    >
      <label className="field">
        <span className="label">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Home, Work, Side project" />
      </label>
      <div className="row" role="radiogroup" aria-label="Colour">
        {PROJECT_COLORS.map((c) => (
          <button type="button" key={c.id} role="radio" aria-checked={color === c.id} aria-label={c.name} className={`swatch${color === c.id ? ' on' : ''}`} style={{ background: c.hex }} onClick={() => setColor(c.id)} />
        ))}
      </div>
      <button className="btn primary" type="submit" disabled={!name.trim()}>Add project</button>
    </form>
  );
}

/** Projects (with the add button) and labels: shared by the desktop sidebar and the phone Browse screen. */
export function ProjectLinks() {
  const { tasks, projects, labels } = useTaskData();
  const [newProject, setNewProject] = useState(false);
  const live = tasks.filter(isOpen);
  const count = (f: (t: (typeof live)[number]) => boolean) => live.filter(f).length || '';
  return (
    <>
      <div className="side-group">
        <span>Projects</span>
        <button className="icon-mini" aria-label="Add project" onClick={() => setNewProject(true)}>+</button>
      </div>
      {!projects.some((p) => !p.archivedAt) && <p className="side-empty muted small">No projects yet. Tap + to add one.</p>}
      {projects.filter((p) => !p.archivedAt).map((p) => (
        <NavLink key={p.id} to={`/projects/${p.id}`} className={cls}>
          <i className="dot" style={{ background: colorHex(p.color) }} aria-hidden="true" />
          <span>{p.name}</span>
          <em>{count((t) => t.projectId === p.id)}</em>
        </NavLink>
      ))}
      {labels.length > 0 && <div className="side-group"><span>Labels</span></div>}
      {labels.map((l) => (
        <NavLink key={l.id} to={`/labels/${l.id}`} className={cls}>
          <i className="dot" style={{ background: colorHex(l.color) }} aria-hidden="true" />
          <span>@{l.name}</span>
        </NavLink>
      ))}
      <Sheet open={newProject} title="New project" onClose={() => setNewProject(false)}>
        <NewProject onDone={() => setNewProject(false)} />
      </Sheet>
    </>
  );
}

export function SyncBadge() {
  const s = useSync();
  if (!s.enabled) return null;
  const label = { idle: 'Synced', syncing: s.failures ? 'Retrying…' : 'Syncing…', retrying: 'Retrying…', error: 'Sync problem', offline: 'Offline', off: '' }[s.phase];
  return (
    // A status shortcut, not a page: a plain Link so it never shows as selected alongside Settings.
    <Link to="/settings#sync" className="side-link sync-status" title={s.error} aria-label={`Sync status: ${label}. Open sync settings`}>
      <IconSync /> <span>{label}</span>
      <i className={`sync-dot ${s.phase}`} aria-hidden="true" />
    </Link>
  );
}

export function Sidebar() {
  const { tasks } = useTaskData();
  const today = useUI((s) => s.today);
  const setQuickAdd = useUI((s) => s.setQuickAdd);
  const on = useModules();
  const live = tasks.filter(isOpen);
  const count = (f: (t: (typeof live)[number]) => boolean) => live.filter(f).length || '';
  return (
    <>
      {on.tasks && (
        <>
          <button className="btn primary add-btn" onClick={() => setQuickAdd(true)}>
            <IconPlus width={18} height={18} /> Add task
          </button>
          <NavLink to="/" end className={cls}><IconToday /> <span>Today</span><em>{count((t) => !!t.dueDate && t.dueDate <= today)}</em></NavLink>
          <NavLink to="/upcoming" className={cls}><IconUpcoming /> <span>Upcoming</span></NavLink>
          <NavLink to="/inbox" className={cls}><IconInbox /> <span>Inbox</span><em>{count((t) => !t.projectId)}</em></NavLink>
        </>
      )}
      {on.notes && <NavLink to="/notes" className={cls}><IconNotes /> <span>Notes</span></NavLink>}
      {on.tasks && <NavLink to="/goals" className={cls}><IconTarget /> <span>Goals</span></NavLink>}

      {(on.tasks || on.notes) && <ProjectLinks />}

      {on.habits && (
        <>
          <div className="side-group"><span>Habits</span></div>
          {HABIT_TABS.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={cls}><Icon /> <span>{label}</span></NavLink>
          ))}
        </>
      )}
      <div className="side-group" />
      <NavLink to="/settings" className={cls}><IconSettings /> <span>Settings</span></NavLink>
      <SyncBadge />
      <ReportBugLink className="side-link">
        <IconBug /> <span>Report a bug</span>
      </ReportBugLink>
    </>
  );
}

export function Layout() {
  const quickAddOpen = useUI((s) => s.quickAddOpen);
  const today = useUI((s) => s.today);
  const setQuickAdd = useUI((s) => s.setQuickAdd);
  const { projects, labels, settings } = useTaskData();
  const location = useLocation();
  const on = useModules();
  const onTaskPage = on.tasks && !location.pathname.startsWith('/habits') && !location.pathname.startsWith('/notes') && !location.pathname.startsWith('/settings');
  const pathModule = moduleOfPath(location.pathname);
  const projectMatch = location.pathname.match(/^\/projects\/([^/]+)/);
  // Q opens quick add anywhere (unless typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!on.tasks || e.key.toLowerCase() !== 'q' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      setQuickAdd(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setQuickAdd, on.tasks]);

  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <Link to="/" className="nav-brand" aria-label="Greenbit home">
          <LogoMark size={34} />
          <span>Greenbit</span>
        </Link>
        <div className="side-links">
          <Sidebar />
        </div>
        <div className="nav-links">
          {MOBILE_TABS.filter((t) => on[t.module]).map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
          <NavLink to="/browse" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <IconBrowse />
            <span>Browse</span>
          </NavLink>
        </div>
        <Credit className="nav-credit" />
      </nav>
      <main className="main" id="main">
        <Link to="/" className="mobile-brand" aria-label="Greenbit home">
          <LogoMark size={30} />
          <span>Greenbit</span>
        </Link>
        {pathModule && !on[pathModule] ? <Navigate to={homePath(on)} replace /> : <Outlet />}
      </main>
      <AnimatePresence>
        {onTaskPage && !quickAddOpen && (
          <motion.button className="fab" aria-label="Add task" onClick={() => setQuickAdd(true)} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
            <IconPlus width={26} height={26} />
          </motion.button>
        )}
      </AnimatePresence>
      <Sheet open={quickAddOpen} title="Add task" onClose={() => setQuickAdd(false)}>
        <QuickAdd projects={projects} labels={labels} weekStartsOn={settings.weekStartsOn} key={location.pathname}
          defaults={projectMatch ? { projectId: projectMatch[1] } : location.pathname === '/' ? { dueDate: today } : {}} onClose={() => setQuickAdd(false)} closeOnAdd />
      </Sheet>
      <SyncAlert />
      <StorageAlert />
      <Welcome />
      <Celebration />
      <Toasts />
    </div>
  );
}
