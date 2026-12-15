import type { Modules, Settings } from './types';

export type ModuleId = keyof Modules;
export type { Modules };

export const MODULE_IDS: ModuleId[] = ['tasks', 'notes', 'habits'];
export const ALL_MODULES: Modules = { tasks: true, notes: true, habits: true };

/** The saved choice with anything missing filled in as on; if all were somehow off, everything is on. */
export function modulesOf(settings: Pick<Settings, 'modules'> | undefined): Modules {
  const m = { ...ALL_MODULES, ...settings?.modules };
  return MODULE_IDS.some((k) => m[k]) ? m : { ...ALL_MODULES };
}

/** Turns one module on or off, refusing to turn off the last one left on. */
export function toggleModule(m: Modules, id: ModuleId, on: boolean): Modules {
  const next = { ...m, [id]: on };
  return MODULE_IDS.some((k) => next[k]) ? next : m;
}

/** Where the app opens: Today with tasks, else Notes, else the garden. */
export function homePath(m: Modules): string {
  return m.tasks ? '/' : m.notes ? '/notes' : '/habits';
}

/** The module a route belongs to; null for shared screens (Browse, Settings, sync, projects). */
export function moduleOfPath(path: string): ModuleId | null {
  if (path === '/' || /^\/(upcoming|inbox|labels|goals)(\/|$)/.test(path)) return 'tasks';
  if (/^\/notes(\/|$)/.test(path)) return 'notes';
  if (/^\/habits(\/|$)/.test(path)) return 'habits';
  return null;
}

/** Ask a brand-new person what they want: never asked before and nothing stored yet. */
export function needsWelcome(settings: Pick<Settings, 'modulesChosenAt' | 'modules'>, hasData: boolean): boolean {
  return !settings.modulesChosenAt && !settings.modules && !hasData;
}
