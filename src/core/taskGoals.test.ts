import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { completedByDay, DEFAULT_TASK_GOALS, goalJustReached, goalsSummary, isRestDay, setVacation, taskGoalsOf } from './taskGoals';
import type { Task, TaskGoals } from './types';

// 2026-12-09 is a Wednesday; with weeks starting Monday its week is Dec 7–13.
const TODAY = '2026-12-09';
let n = 0;
const T = (over: Partial<Task> = {}): Task => ({ id: `t${++n}`, title: 'x', priority: 4, labels: [], reminders: [], order: n, createdAt: '2026-01-01', ...over });
const done = (date: string, times = 1) => Array.from({ length: times }, () => T({ completedAt: `${date}T10:00:00Z`, completions: [date] }));
const goals = (over: Partial<TaskGoals> = {}) => ({ weekStartsOn: 1 as const, taskGoals: { ...DEFAULT_TASK_GOALS, daily: 2, weekly: 6, daysOff: [], ...over } });

describe('task goals', () => {
  it('counts completions per local day: each repeat of a recurring task, a one-off task while it is done', () => {
    const tasks = [
      T({ recurrence: { freq: 'daily', interval: 1 }, completions: ['2026-12-07', '2026-12-08'] }),
      T({ completedAt: '2026-12-08T23:30:00Z', completions: ['2026-12-09'] }), // local date wins over UTC
      T({ completedAt: '2026-12-06T09:00:00Z' }), // older task without a local date
      T({ completions: ['2026-12-08'] }), // reopened: not counted
      T({ completedAt: '2026-12-08T09:00:00Z', completions: ['2026-12-08'], deletedAt: '2026-12-08T10:00:00Z' }),
    ];
    expect(Object.fromEntries(completedByDay(tasks))).toEqual({ '2026-12-07': 1, '2026-12-08': 1, '2026-12-09': 1, '2026-12-06': 1 });
  });

  it('today and this week', () => {
    const s = goalsSummary([...done(TODAY, 2), ...done('2026-12-07', 3), ...done('2026-12-06', 5)], goals(), TODAY);
    expect(s.today).toEqual({ done: 2, goal: 2, met: true, rest: false });
    expect(s.week).toMatchObject({ done: 5, goal: 6, met: false, start: '2026-12-07', end: '2026-12-13' });
    expect(s.days.map((d) => d.count)).toEqual([0, 0, 0, 5, 3, 0, 2]);
  });

  it('daily streak: today counts once met, an open today does not break it, a missed day does', () => {
    const base = [...done('2026-12-05', 2), ...done('2026-12-06', 2), ...done('2026-12-07', 2), ...done('2026-12-08', 2)];
    expect(goalsSummary(base, goals(), TODAY).dailyStreak).toBe(4);
    expect(goalsSummary([...base, ...done(TODAY, 2)], goals(), TODAY).dailyStreak).toBe(5);
    const gap = base.filter((t) => t.completions?.[0] !== '2026-12-07');
    const s = goalsSummary(gap, goals(), TODAY);
    expect(s.dailyStreak).toBe(1);
    expect(s.bestDailyStreak).toBe(2);
  });

  it('days off and vacations never break the daily streak', () => {
    // Sat 12-05 and Sun 12-06 off with nothing done; Mon and Tue met.
    const tasks = [...done('2026-12-04', 2), ...done('2026-12-07', 2), ...done('2026-12-08', 2)];
    expect(goalsSummary(tasks, goals(), TODAY).dailyStreak).toBe(2);
    expect(goalsSummary(tasks, goals({ daysOff: [0, 6] }), TODAY).dailyStreak).toBe(3);
    expect(goalsSummary(tasks, goals({ vacations: [{ from: '2026-12-05', to: '2026-12-06' }] }), TODAY).dailyStreak).toBe(3);
    expect(isRestDay(taskGoalsOf(goals({ daysOff: [3] })), TODAY)).toBe(true);
  });

  it('weekly streak, with a vacation week skipped', () => {
    const weeks = ['2026-11-16', '2026-11-30'].flatMap((d) => done(d, 6)); // week of 11-23 missed
    expect(goalsSummary(weeks, goals(), TODAY).weeklyStreak).toBe(1);
    expect(goalsSummary(weeks, goals({ vacations: [{ from: '2026-11-25', to: '2026-11-27' }] }), TODAY).weeklyStreak).toBe(2);
    expect(goalsSummary([...weeks, ...done(TODAY, 6)], goals(), TODAY).weeklyStreak).toBe(2);
  });

  it('vacation mode on and off keeps its history', () => {
    const g = taskGoalsOf(goals());
    const on = setVacation(g, true, '2026-12-01');
    expect(on).toEqual([{ from: '2026-12-01' }]);
    expect(setVacation({ ...g, vacations: on }, true, TODAY)).toBe(on);
    expect(setVacation({ ...g, vacations: on }, false, TODAY)).toEqual([{ from: '2026-12-01', to: '2026-12-08' }]);
    expect(setVacation({ ...g, vacations: [{ from: TODAY }] }, false, TODAY)).toEqual([]);
    expect(goalsSummary([], { weekStartsOn: 1, taskGoals: { vacations: on } }, TODAY).vacation).toBe(true);
  });

  it('celebrates the goal that was just reached, unless turned off', () => {
    const before = goalsSummary(done(TODAY, 1), goals(), TODAY);
    const after = goalsSummary(done(TODAY, 2), goals(), TODAY);
    expect(goalJustReached(before, after)).toBe('daily');
    expect(goalJustReached(after, after)).toBeNull();
    expect(goalJustReached(before, goalsSummary(done(TODAY, 2), goals({ celebrate: false }), TODAY))).toBeNull();
    const week = goalsSummary([...done('2026-12-07', 4), ...done(TODAY, 1)], goals(), TODAY);
    expect(goalJustReached(week, goalsSummary([...done('2026-12-07', 4), ...done(TODAY, 2)], goals(), TODAY))).toBe('weekly');
  });

  it('defaults when nothing is set', () => {
    const s = goalsSummary([], { weekStartsOn: 1 }, TODAY);
    expect(s.goals).toEqual(DEFAULT_TASK_GOALS);
    expect([s.dailyStreak, s.weeklyStreak, s.today.done]).toEqual([0, 0, 0]);
    expect(addDays(TODAY, 0)).toBe(TODAY);
  });
});
