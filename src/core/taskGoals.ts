import { addDays, parseDate } from './dates';
import { periodOf } from './periods';
import type { Settings, Task, TaskGoals, Vacation, WeekStart } from './types';

export type { TaskGoals, Vacation };

export const DEFAULT_TASK_GOALS: TaskGoals = { enabled: true, daily: 5, weekly: 25, celebrate: true, daysOff: [0, 6], vacations: [] };

export const GOAL_LIMITS = { daily: { min: 1, max: 50 }, weekly: { min: 1, max: 300 } } as const;

export const taskGoalsOf = (settings: Pick<Settings, 'taskGoals'> | undefined): TaskGoals => ({ ...DEFAULT_TASK_GOALS, ...settings?.taskGoals });

export const onVacation = (goals: TaskGoals, date: string) => goals.vacations.some((v) => v.from <= date && (!v.to || date <= v.to));
export const vacationOn = (goals: TaskGoals) => goals.vacations.some((v) => !v.to);

/** A day that can't break the daily streak: a day off or a vacation day. */
export const isRestDay = (goals: TaskGoals, date: string) => goals.daysOff.includes(parseDate(date).getDay()) || onVacation(goals, date);

/** Turn vacation mode on or off today; returns the new list (history is kept for past streaks). */
export function setVacation(goals: TaskGoals, on: boolean, today: string): Vacation[] {
  const rest = goals.vacations.filter((v) => v.to);
  if (on) return vacationOn(goals) ? goals.vacations : [...rest, { from: today }];
  const open = goals.vacations.find((v) => !v.to);
  if (!open) return goals.vacations;
  // Turned off on the day it started: nothing to remember.
  return open.from >= today ? rest : [...rest, { from: open.from, to: addDays(today, -1) }];
}

/**
 * Local dates on which tasks were completed, one per completion. A recurring task counts each
 * time it was checked off; a one-off task counts once, while it's still completed. Older one-off
 * tasks have no local completion date, so the date part of completedAt stands in.
 */
export function completionDates(tasks: Task[]): string[] {
  const out: string[] = [];
  for (const t of tasks) {
    if (t.deletedAt) continue;
    if (t.recurrence) out.push(...(t.completions ?? []));
    else if (t.completedAt) out.push(t.completions?.at(-1) ?? t.completedAt.slice(0, 10));
  }
  return out;
}

export function completedByDay(tasks: Task[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of completionDates(tasks)) m.set(d, (m.get(d) ?? 0) + 1);
  return m;
}

export interface GoalDay {
  date: string;
  count: number;
  met: boolean;
  /** A day off or vacation day. */
  rest: boolean;
}

export interface GoalsSummary {
  goals: TaskGoals;
  today: { done: number; goal: number; met: boolean; rest: boolean };
  week: { done: number; goal: number; met: boolean; start: string; end: string };
  /** Days in a row the daily goal was met. Rest days are skipped; today counts once it's met. */
  dailyStreak: number;
  bestDailyStreak: number;
  /** Weeks in a row the weekly goal was met; this week counts once it's met. */
  weeklyStreak: number;
  bestWeeklyStreak: number;
  /** The last 7 days, oldest first. */
  days: GoalDay[];
  vacation: boolean;
}

/** How far back streaks look (about 3 years), so a long history stays cheap. */
const HORIZON_DAYS = 1100;

export function goalsSummary(tasks: Task[], settings: Pick<Settings, 'taskGoals' | 'weekStartsOn'>, today: string): GoalsSummary {
  const goals = taskGoalsOf(settings);
  const weekStartsOn: WeekStart = settings.weekStartsOn ?? 1;
  const byDay = completedByDay(tasks);
  const count = (d: string) => byDay.get(d) ?? 0;
  const dayMet = (d: string) => count(d) >= goals.daily;

  const dates = [...byDay.keys()].filter((d) => d <= today).sort();
  const first = dates[0] && dates[0] > addDays(today, -HORIZON_DAYS) ? dates[0] : addDays(today, -HORIZON_DAYS);

  // Daily: walk from the first completion to today. A met day extends the run, an unmet rest day
  // is skipped, any other unmet day ends it, except today, which is still open.
  let run = 0;
  let best = 0;
  if (dates.length) {
    for (let d = first; d <= today; d = addDays(d, 1)) {
      if (dayMet(d)) best = Math.max(best, ++run);
      else if (d !== today && !isRestDay(goals, d)) run = 0;
    }
  }

  // Weekly: the same, a week at a time. A week touching a vacation can't end the run.
  const week = periodOf(today, 'weekly', weekStartsOn);
  const weekDone = (start: string) => {
    let n = 0;
    for (let i = 0; i < 7; i++) n += count(addDays(start, i));
    return n;
  };
  let wRun = 0;
  let wBest = 0;
  if (dates.length) {
    for (let s = periodOf(first, 'weekly', weekStartsOn).start; s <= week.start; s = addDays(s, 7)) {
      if (weekDone(s) >= goals.weekly) wBest = Math.max(wBest, ++wRun);
      else if (s !== week.start && !Array.from({ length: 7 }, (_, i) => addDays(s, i)).some((d) => onVacation(goals, d))) wRun = 0;
    }
  }

  const done = count(today);
  const wDone = weekDone(week.start);
  return {
    goals,
    today: { done, goal: goals.daily, met: done >= goals.daily, rest: isRestDay(goals, today) },
    week: { done: wDone, goal: goals.weekly, met: wDone >= goals.weekly, start: week.start, end: week.end },
    dailyStreak: run,
    bestDailyStreak: best,
    weeklyStreak: wRun,
    bestWeeklyStreak: wBest,
    days: Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i - 6);
      return { date: d, count: count(d), met: dayMet(d), rest: isRestDay(goals, d) };
    }),
    vacation: vacationOn(goals),
  };
}

/** Which goal (if any) a completion just reached, for the celebration. */
export function goalJustReached(before: GoalsSummary, after: GoalsSummary): 'daily' | 'weekly' | null {
  if (!after.goals.enabled || !after.goals.celebrate) return null;
  if (after.week.met && !before.week.met) return 'weekly';
  if (after.today.met && !before.today.met) return 'daily';
  return null;
}
