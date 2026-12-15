import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ALL_MODULES, homePath, needsWelcome, type Modules } from '../core/modules';
import { db } from '../db/db';
import { repo } from '../db/repo';
import { ModulePicker } from './ModulePicker';
import { Sheet } from './Sheet';

/** Has anything been stored yet (a habit, task, note or project, deleted or not)? */
async function hasData(): Promise<boolean> {
  const counts = await Promise.all([db.habits.count(), db.tasks.count(), db.notes.count(), db.projects.count()]);
  return counts.some((n) => n > 0);
}

/**
 * First run: ask which parts of the app the person wants. Shown once, only on a device with
 * nothing stored and no choice made (a device that joins sync gets the choice with the settings).
 */
export function Welcome() {
  const location = useLocation();
  const navigate = useNavigate();
  const show = useLiveQuery(async () => needsWelcome(await repo.getSettings(), await hasData()), []);
  const [picked, setPicked] = useState<Modules>(ALL_MODULES);
  const [open, setOpen] = useState(false);
  // Decide once, on the first read, so data arriving later (a sync, a first task) doesn't pop it up.
  const decided = useRef(false);
  useEffect(() => {
    if (show === undefined || decided.current) return;
    decided.current = true;
    if (show && !location.pathname.startsWith('/sync')) setOpen(true);
  }, [show, location.pathname]);

  const done = async () => {
    setOpen(false);
    await repo.updateSettings({ modules: picked, modulesChosenAt: new Date().toISOString() });
    if (!picked.tasks) navigate(homePath(picked), { replace: true });
  };

  return (
    <Sheet open={open} title="Welcome to Greenbit 🌱" onClose={done}>
      <div className="stack">
        <p>Pick what you'd like to use. Not everyone wants habits or notes, so turn off anything you don't need.</p>
        <ModulePicker value={picked} onChange={setPicked} />
        <p className="muted small">You can change this any time in Settings → Features. Nothing is deleted when you turn a part off.</p>
        <button className="btn primary" onClick={done}>Get started</button>
      </div>
    </Sheet>
  );
}
