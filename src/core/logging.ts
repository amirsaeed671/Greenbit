import type { Entry, Habit } from './types';

/** Helpers behind the habit log sheet and the one-tap log button. */

/** The amount to start from: the habit's most recent entry (people tend to log the same amount), else 1. */
export function defaultAmount(entries: Entry[], habitId: string): number {
  let best: Entry | undefined;
  // Latest day first; within a day, the entry written last (updatedAt is stamped on every save).
  const key = (e: Entry) => `${e.date}|${e.updatedAt ?? ''}`;
  for (const e of entries) if (e.habitId === habitId && !e.deletedAt && (!best || key(e) >= key(best))) best = e;
  return best && best.volume > 0 ? best.volume : 1;
}

/** "+" chips sized to the habit: small steps for "8 glasses", bigger ones for "60 minutes". */
export function quickAmounts(habit: Pick<Habit, 'stretch'>): number[] {
  if (habit.stretch <= 10) return [1, 2, 5];
  if (habit.stretch <= 100) return [1, 5, 10];
  return [10, 25, 50];
}

export interface Milestone {
  tier: 'minimum' | 'target' | 'stretch';
  value: number;
  /** How much more reaches it from `current`. */
  add: number;
}

/** The thresholds not reached yet, each with the amount that reaches it. Equal thresholds show once. */
export function milestonesAhead(habit: Pick<Habit, 'minimum' | 'target' | 'stretch'>, current: number): Milestone[] {
  const out: Milestone[] = [];
  for (const tier of ['minimum', 'target', 'stretch'] as const) {
    const value = habit[tier];
    if (value > current && !out.some((m) => m.value === value)) out.push({ tier, value, add: roundAmount(value - current) });
  }
  return out;
}

/** Avoids 0.30000000000000004 when amounts are decimals. */
export const roundAmount = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The unit to show next to an amount. Units are typed in the plural ("glasses", "pages"), so 1 takes the
 * singular: "1 glass", "1 page", "1 story". Units that aren't plural English words ("km", "min") stay as they are.
 */
export function unitFor(n: number, unit: string): string {
  if (n !== 1) return unit;
  const u = unit.trim();
  if (/[^aeiou]ies$/i.test(u)) return u.slice(0, -3) + 'y';
  if (/(ss|sh|ch|x|z)es$/i.test(u)) return u.slice(0, -2);
  if (/[^su]s$/i.test(u) && u.length > 3) return u.slice(0, -1);
  return u;
}

export const formatAmount = (n: number, unit: string) => `${roundAmount(n).toLocaleString()} ${unitFor(n, unit)}`;
