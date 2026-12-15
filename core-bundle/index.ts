/**
 * core.js: Greenbit's pure logic for the Android widgets and popups (plan §3.5).
 *
 * Bundled by build.mjs into one ES2020 file with no imports and run in an embedded JS engine
 * (JavaScriptSandbox, or QuickJS where that's missing). It imports only pure modules, so the
 * widgets parse, complete, sort and merge exactly as the app does. Every function takes and
 * returns plain JSON. Native code calls `GreenbitCore.call(name, argsJson)`.
 *
 * Time zone: functions never read the clock or the engine's time zone. The caller passes
 * `today` (YYYY-MM-DD), `nowTime` (HH:mm) and `nowIso` in the device's local time.
 */
import { format } from 'date-fns';
import { summarize, dailyActivity } from '../src/core/analytics';
import { addDays, parseDate } from '../src/core/dates';
import { decode, encode, receive, tick } from '../src/core/hlc';
import { periodOf } from '../src/core/periods';
import { plantState } from '../src/core/plant';
import { parseQuickAdd } from '../src/core/quickadd';
import { allReminders } from '../src/core/reminders';
import { SYNCED } from '../src/core/synced';
import { modulesOf, type Modules } from '../src/core/modules';
import { goalsSummary, type GoalsSummary } from '../src/core/taskGoals';
import { compareTasks, completionPatch, describeRecurrence, isOpen, isOverdue, reminderTime } from '../src/core/tasks';
import type { Entry, Habit, Label, Note, Priority, Project, Settings, Task, WeekStart } from '../src/core/types';
import { DEFAULT_SETTINGS } from '../src/core/types';
import { tierForVolume, volumeForPeriod } from '../src/core/volume';
import { mergeStates, type SyncState } from '../src/sync/merge';
import { dueLabel, formatTime } from '../src/components/tasks/format';
import { colorHex, PROJECT_COLORS } from '../src/data/colors';
import { plantById } from '../src/data/plants';

export const CORE_VERSION = 1;

/** The mirror's contents as the native side hands them over: the relay's state shape. */
export interface CoreState {
  tables: Partial<Record<(typeof SYNCED)[number], unknown[]>>;
  settings?: { value: unknown; hlc?: string };
}

const live = <T extends { deletedAt?: string }>(xs: unknown[] | undefined) => ((xs ?? []) as T[]).filter((x) => !x.deletedAt);
const settingsOf = (s: CoreState): Settings => ({ ...DEFAULT_SETTINGS, ...((s.settings?.value as Partial<Settings>) ?? {}) });

/* ------------------------------- tasks ------------------------------- */

export type TaskFilter =
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'overdue' }
  | { kind: 'inbox' }
  | { kind: 'project'; id: string }
  | { kind: 'date'; date: string }
  | { kind: 'completed' };

export interface TaskRow {
  id: string;
  title: string;
  priority: Priority;
  /** e.g. "Today 9:00 AM", "Tomorrow", "Dec 9"; empty when hidden or no date. */
  due: string;
  dueTone: '' | 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';
  overdue: boolean;
  recurring: boolean;
  recurrence?: string;
  projectId?: string;
  projectName?: string;
  projectColor?: string; // hex
  /** Label names, in the task's order (deleted labels left out). */
  labels: string[];
  /** Whether the task has a description (the widget shows a small notes icon). */
  hasDescription: boolean;
  completed: boolean;
  /** In the Completed list: whether the checkbox can reopen it (not for a series still running). */
  canReopen: boolean;
  /** Completed list: the local date it was completed. */
  completedOn?: string;
}

export interface TaskSectionModel {
  title: string;
  /** A date for "add here" defaults (Upcoming days and Pick a date). */
  date?: string;
  rows: TaskRow[];
}

export interface TasksModel {
  title: string;
  count: number;
  sections: TaskSectionModel[];
  emptyText: string;
}

const UPCOMING_DAYS = 14;

function lastCompletion(t: Task): string | undefined {
  const c = t.completions?.length ? [...t.completions].sort().at(-1) : undefined;
  const a = t.completedAt?.slice(0, 10);
  return [c, a].filter(Boolean).sort().at(-1);
}

export function tasksModel(state: CoreState, filter: TaskFilter, today: string, nowTime?: string): TasksModel {
  const tasks = live<Task>(state.tables.tasks);
  const projects = live<Project>(state.tables.projects).filter((p) => !p.archivedAt);
  const projectsById = new Map(projects.map((p) => [p.id, p]));
  const labelsById = new Map(live<Label>(state.tables.labels).map((l) => [l.id, l.name]));
  const row = (t: Task, showDue = true): TaskRow => {
    const p = t.projectId ? projectsById.get(t.projectId) : undefined;
    const d = t.dueDate && showDue ? dueLabel(t.dueDate, today, t.dueTime) : null;
    const done = !!t.completedAt;
    const completedOn = lastCompletion(t);
    return {
      id: t.id,
      title: t.title,
      priority: t.priority,
      due: d?.text ?? (t.dueTime && !showDue ? formatTime(t.dueTime) : ''),
      dueTone: d?.tone ?? '',
      overdue: isOverdue(t, today, nowTime),
      recurring: !!t.recurrence,
      recurrence: t.recurrence ? describeRecurrence(t.recurrence) : undefined,
      projectId: p?.id,
      projectName: p?.name,
      projectColor: p ? colorHex(p.color) : undefined,
      labels: (t.labels ?? []).map((id) => labelsById.get(id)).filter((n): n is string => !!n),
      hasDescription: !!t.description?.trim(),
      completed: done || (filter.kind === 'completed' && !!completedOn),
      canReopen: done,
      completedOn: filter.kind === 'completed' ? completedOn : undefined,
    };
  };
  const open = tasks.filter(isOpen).sort(compareTasks);
  const sections: TaskSectionModel[] = [];
  const overdue = () => open.filter((t) => t.dueDate && t.dueDate < today);
  let title = '';
  let emptyText = 'No tasks';

  switch (filter.kind) {
    case 'today': {
      title = 'Today';
      emptyText = 'All clear for today';
      sections.push({ title: 'Overdue', rows: overdue().map((t) => row(t)) });
      sections.push({ title: 'Today', date: today, rows: open.filter((t) => t.dueDate === today).map((t) => row(t, false)) });
      break;
    }
    case 'upcoming': {
      title = 'Upcoming';
      const end = addDays(today, UPCOMING_DAYS - 1);
      sections.push({ title: 'Overdue', rows: overdue().map((t) => row(t)) });
      for (let i = 0; i < UPCOMING_DAYS; i++) {
        const d = addDays(today, i);
        const name = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : format(parseDate(d), 'EEEE');
        sections.push({ title: `${format(parseDate(d), 'MMM d')} · ${name}`, date: d, rows: open.filter((t) => t.dueDate === d).map((t) => row(t, false)) });
      }
      sections.push({ title: 'Later', rows: open.filter((t) => t.dueDate && t.dueDate > end).map((t) => row(t)) });
      sections.push({ title: 'No date', rows: open.filter((t) => !t.dueDate).map((t) => row(t)) });
      break;
    }
    case 'overdue':
      title = 'Overdue';
      emptyText = 'Nothing overdue';
      sections.push({ title: 'Overdue', rows: open.filter((t) => isOverdue(t, today, nowTime)).map((t) => row(t)) });
      break;
    case 'inbox':
      title = 'Inbox';
      emptyText = 'Your inbox is empty';
      sections.push({ title: 'Inbox', rows: open.filter((t) => !t.projectId || !projectsById.has(t.projectId)).map((t) => row(t)) });
      break;
    case 'project': {
      const p = projectsById.get(filter.id);
      title = p?.name ?? 'Project not found';
      emptyText = p ? 'No open tasks here' : 'This project was deleted or archived';
      sections.push({ title: title, rows: p ? open.filter((t) => t.projectId === p.id).map((t) => row(t)) : [] });
      break;
    }
    case 'date':
      title = dueLabel(filter.date, today).text;
      sections.push({ title, date: filter.date, rows: open.filter((t) => t.dueDate === filter.date).map((t) => row(t, false)) });
      break;
    case 'completed': {
      title = 'Completed';
      emptyText = 'Nothing completed in the last 7 days';
      const from = addDays(today, -6);
      const done = tasks
        .map((t) => ({ t, on: lastCompletion(t) }))
        .filter((x): x is { t: Task; on: string } => !!x.on && x.on >= from && x.on <= today)
        .sort((a, b) => b.on.localeCompare(a.on) || (b.t.completedAt ?? '').localeCompare(a.t.completedAt ?? '') || a.t.title.localeCompare(b.t.title));
      sections.push({ title: 'Last 7 days', rows: done.map((x) => row(x.t)) });
      break;
    }
  }
  const nonEmpty = sections.filter((s) => s.rows.length || s.date === today || filter.kind === 'date');
  return { title, count: sections.reduce((n, s) => n + s.rows.length, 0), sections: nonEmpty, emptyText };
}

/** The task after checking it off (a recurring task moves to its next due date). */
export function completeTask(task: Task, today: string, nowIso: string): Task {
  return { ...task, ...completionPatch(task, today, nowIso) };
}

/** Same rule as taskRepo.reopen: clears completedAt. */
export function reopenTask(task: Task): Task {
  const { completedAt: _c, ...rest } = task;
  return rest as Task;
}

/* ------------------------------- quick add ------------------------------- */

export interface QuickAddOverrides {
  dueDate?: string;
  dueTime?: string;
  projectId?: string;
  priority?: Priority;
}

export interface QuickAddResult {
  /** Highlighting and the live preview under the field. */
  title: string;
  tokens: { kind: string; start: number; end: number; text: string }[];
  dueDate?: string;
  dueTime?: string;
  due: string;
  priority: Priority;
  projectId?: string;
  projectName: string;
  recurrence?: string;
  /** A #project that doesn't exist yet: the popup creates it (with this colour) when saving. */
  newProject?: { name: string; color: string };
  /** Typed @labels or !reminders: kept as text in v1; the popup says they're set in the app. */
  unsupported: ('label' | 'reminder')[];
  /** The task to store, minus id, order and clock fields the native side assigns. null when there's no title. */
  task: Omit<Task, 'id' | 'order' | 'hlc' | 'updatedAt'> | null;
}

export function quickAdd(text: string, today: string, state: CoreState, overrides: QuickAddOverrides = {}): QuickAddResult {
  const projects = live<Project>(state.tables.projects).filter((p) => !p.archivedAt);
  const settings = settingsOf(state);
  // Labels and reminders aren't set from widgets in v1, so their tokens stay part of the title.
  const p = parseQuickAdd(text, today, { projects: projects.map((x) => x.name), labels: [], weekStartsOn: settings.weekStartsOn });
  const unsupported = new Set<'label' | 'reminder'>();
  const tokens = p.tokens.filter((t) => {
    if (t.kind === 'label' || t.kind === 'reminder') {
      unsupported.add(t.kind);
      return false;
    }
    return true;
  });
  let title = p.title;
  if (unsupported.size) {
    // Rebuild the title from the text minus the tokens that were applied.
    let s = text;
    for (const t of [...tokens].sort((a, b) => b.start - a.start)) s = s.slice(0, t.start) + s.slice(t.end);
    title = s.replace(/\s+/g, ' ').trim();
  }
  const dueDate = p.dueDate ?? overrides.dueDate;
  const dueTime = dueDate ? (p.dueTime ?? overrides.dueTime) : undefined;
  const priority = p.priority ?? overrides.priority ?? 4;
  let projectId = overrides.projectId && projects.some((x) => x.id === overrides.projectId) ? overrides.projectId : undefined;
  let newProject: QuickAddResult['newProject'];
  if (p.project) {
    const match = projects.find((x) => x.name.toLowerCase() === p.project!.toLowerCase());
    if (match) projectId = match.id;
    else if (p.project.toLowerCase() === 'inbox') projectId = undefined;
    else {
      projectId = undefined;
      // Same colour choice as taskRepo.resolveNames.
      newProject = { name: p.project.trim(), color: PROJECT_COLORS[(projects.length * 3 + 7) % PROJECT_COLORS.length].id };
    }
  }
  const projectName = newProject?.name ?? projects.find((x) => x.id === projectId)?.name ?? 'Inbox';
  return {
    title,
    tokens,
    dueDate,
    dueTime,
    due: dueDate ? dueLabel(dueDate, today, dueTime).text : '',
    priority,
    projectId,
    projectName,
    recurrence: p.recurrence ? describeRecurrence(p.recurrence) : undefined,
    newProject,
    unsupported: [...unsupported],
    task: title
      ? {
          title,
          projectId,
          priority,
          labels: [],
          dueDate,
          dueTime,
          recurrence: p.recurrence,
          reminders: [],
          createdAt: today,
        }
      : null,
  };
}

/* ------------------------------- habits ------------------------------- */

export interface HabitRow {
  id: string;
  name: string;
  unit: string;
  frequency: Habit['frequency'];
  /** "today", "this week", "this month" */
  period: string;
  volume: number;
  minimum: number;
  target: number;
  stretch: number;
  tier: string;
  streak: number;
  plant: { species: string; stage: string; wilting: boolean; leaf: string; flower: string; center: string };
  /** What one tap on ＋ adds. */
  quickAmount: number;
}

export function habitsModel(state: CoreState, today: string, weekStartsOn?: WeekStart): HabitRow[] {
  const w = weekStartsOn ?? settingsOf(state).weekStartsOn;
  const habits = live<Habit>(state.tables.habits).filter((h) => !h.archivedAt);
  const entries = live<Entry>(state.tables.entries);
  return habits.map((h) => {
    const period = periodOf(today, h.frequency, w);
    const volume = volumeForPeriod(entries, h.id, period);
    const ps = plantState(h, entries, today, w);
    const sp = plantById(h.plant);
    return {
      id: h.id,
      name: h.name,
      unit: h.unit,
      frequency: h.frequency,
      period: { daily: 'today', weekly: 'this week', monthly: 'this month' }[h.frequency],
      volume,
      minimum: h.minimum,
      target: h.target,
      stretch: h.stretch,
      tier: tierForVolume(volume, h),
      streak: ps.streak,
      plant: { species: sp.id, stage: ps.stage, wilting: ps.wilting, leaf: sp.leaf, flower: sp.flower, center: sp.center },
      quickAmount: mostUsedAmount(entries, h.id),
    };
  });
}

/* ------------------------------ insights widget ------------------------------ */

export interface InsightsModel {
  /** How many days the figures cover (today included). */
  days: number;
  habits: number;
  /** Share of finished periods met, as on the Insights page; null before any period finished. */
  rate: number | null;
  met: number;
  decided: number;
  /** Change in rate against the window before, in percentage points; null when either is unknown. */
  rateChange: number | null;
  activeDays: number;
  totalDays: number;
  sunlight: number;
  best: { name: string; streak: number; frequency: Habit['frequency'] } | null;
  /** Tasks checked off in the last 7 days (recurring ones count each time). */
  tasksDone: number;
  /** The last `heatDays` days, oldest first: 0 nothing tended … 4 everything; null before any habit existed. */
  heat: { date: string; level: number | null }[];
}

/** The Insights page's headline numbers for the last `days` days, all habits together. */
export function insightsModel(state: CoreState, today: string, days = 30, heatDays = 28, weekStartsOn?: WeekStart): InsightsModel {
  const w = weekStartsOn ?? settingsOf(state).weekStartsOn;
  const habits = live<Habit>(state.tables.habits).filter((h) => !h.archivedAt);
  const entries = live<Entry>(state.tables.entries);
  const start = addDays(today, -(days - 1));
  const s = habits.length ? summarize(habits, entries, today, w, start) : null;
  const prevEnd = addDays(start, -1);
  const prev = habits.length ? summarize(habits.filter((h) => h.createdAt <= prevEnd), entries, prevEnd, w, addDays(start, -days)) : null;
  const dates: string[] = [];
  for (let i = heatDays - 1; i >= 0; i--) dates.push(addDays(today, -i));
  const from7 = addDays(today, -6);
  let tasksDone = 0;
  for (const t of live<Task>(state.tables.tasks)) {
    const on = new Set((t.completions ?? []).filter((d) => d >= from7 && d <= today));
    const c = t.completedAt?.slice(0, 10);
    if (c && c >= from7 && c <= today) on.add(c);
    tasksDone += on.size;
  }
  return {
    days,
    habits: habits.length,
    rate: s?.rate ?? null,
    met: s?.met ?? 0,
    decided: s?.decided ?? 0,
    rateChange: s?.rate != null && prev?.rate != null ? Math.round((s.rate - prev.rate) * 100) : null,
    activeDays: s?.activeDays ?? 0,
    totalDays: s?.totalDays ?? days,
    sunlight: s?.sunlight ?? 0,
    best: s?.bestCurrentStreak?.streak ? { name: s.bestCurrentStreak.habit.name, streak: s.bestCurrentStreak.streak, frequency: s.bestCurrentStreak.habit.frequency } : null,
    tasksDone,
    heat: (habits.length ? dailyActivity(habits, entries, today, dates) : dates.map((date) => ({ date, level: null }))).map((d) => ({ date: d.date, level: d.level })),
  };
}

/** Which of tasks, notes and habits are on; a widget for one that's off says so instead. */
export function modules(state: CoreState): Modules {
  return modulesOf(settingsOf(state));
}

/* ------------------------------- goals widget ------------------------------- */

/** The Goals page in brief: today's and this week's progress against the task goals, and the streaks. */
export function goalsModel(state: CoreState, today: string): GoalsSummary {
  return goalsSummary(live<Task>(state.tables.tasks), settingsOf(state), today);
}

/** The most common amount among the habit's last 20 entries (ties: the most recent); 1 if none. */
export function mostUsedAmount(entries: Entry[], habitId: string): number {
  const recent = entries
    .filter((e) => e.habitId === habitId && !e.deletedAt && e.volume > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .slice(0, 20);
  if (!recent.length) return 1;
  const count = new Map<number, number>();
  for (const e of recent) count.set(e.volume, (count.get(e.volume) ?? 0) + 1);
  let best = recent[0].volume;
  for (const e of recent) if (count.get(e.volume)! > count.get(best)!) best = e.volume;
  return best;
}

/* ------------------------------- notes ------------------------------- */

export interface NoteRow {
  id: string;
  title: string;
  preview: string;
  pinned: boolean;
  updatedAt?: string;
}

/** Markdown → plain text for a 2–3 line preview. */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, ''))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{0,}:?\s*$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*(?:-{3,}|\*{3,})\s*$/gm, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

export function notesModel(state: CoreState, limit = 30): NoteRow[] {
  return live<Note>(state.tables.notes)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))
    .slice(0, limit)
    .map((n) => ({ id: n.id, title: n.title.trim() || 'Untitled', preview: plainText(n.body).slice(0, 240), pinned: n.pinned, updatedAt: n.updatedAt }));
}

/** Lines that start a Markdown block (and so need no hard break before them). */
const BLOCK_START = /^\s{0,3}(?:#{1,6}\s|>|[-*+]\s|\d+[.)]\s|```|~~~|\|)/;

/**
 * A note from the Quick-note popup. The body is Markdown, as in the app's editor: "# Plan" is a
 * heading and "- milk" a list item. A line break between two plain lines is kept (a Markdown hard
 * break), since in a text box Enter means a new line; code blocks are left exactly as typed.
 */
export function quickNote(title: string, body: string, nowIso: string, projectId?: string): Omit<Note, 'id' | 'hlc' | 'updatedAt'> {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  let fenced = false;
  const md = lines
    .map((line, i) => {
      if (/^\s{0,3}(?:```|~~~)/.test(line)) {
        fenced = !fenced;
        return line;
      }
      const next = lines[i + 1];
      const breakAfter = !fenced && line.trim() !== '' && !!next?.trim() && !BLOCK_START.test(next) && !/^\s{0,3}(?:#{1,6}\s|\|)/.test(line);
      return breakAfter ? `${line.trimEnd()}  ` : line;
    })
    .join('\n');
  return { title: title.trim(), body: md.trim(), pinned: false, projectId, labels: [], createdAt: nowIso };
}

/* ------------------------------- reminders ------------------------------- */

/** Upcoming reminder fire times as local 'YYYY-MM-DDTHH:mm' (the native side converts with the device zone). */
export function reminderTimes(state: CoreState, nowLocal: string, limit = 50) {
  return allReminders(live<Task>(state.tables.tasks))
    .filter((r) => r.atLocal > nowLocal)
    .slice(0, limit)
    .map(({ key, taskId, title, atLocal }) => ({ key, taskId, title, atLocal }));
}

/* ------------------------------- sync ------------------------------- */

export function merge(local: SyncState, remote: SyncState | null, now: number) {
  return mergeStates(local, remote, now);
}

export function hlcTick(last: string | null, device: string, now: number): string {
  const c = last ? decode(last) : { ms: 0, counter: 0, device };
  return encode(tick({ ...c, device }, now));
}

export function hlcReceive(last: string | null, device: string, remote: string, now: number): string {
  const c = last ? decode(last) : { ms: 0, counter: 0, device };
  return encode(receive({ ...c, device }, remote, now));
}

/* ------------------------------- dispatch ------------------------------- */

export const api = {
  version: () => CORE_VERSION,
  tasksModel,
  completeTask,
  reopenTask,
  quickAdd,
  habitsModel,
  insightsModel,
  goalsModel,
  modules,
  mostUsedAmount,
  notesModel,
  quickNote,
  reminderTimes,
  reminderTime,
  merge,
  hlcTick,
  hlcReceive,
} as const;

export type ApiName = keyof typeof api;

/** The one entry point native code uses: `GreenbitCore.call("tasksModel", "[state, filter, today]")` → JSON. */
export function call(name: string, argsJson: string): string {
  const fn = (api as Record<string, (...a: unknown[]) => unknown>)[name];
  if (!fn) return JSON.stringify({ error: `Unknown function: ${name}` });
  try {
    return JSON.stringify({ ok: fn(...(JSON.parse(argsJson) as unknown[])) ?? null });
  } catch (e) {
    return JSON.stringify({ error: (e as Error).message ?? String(e) });
  }
}
