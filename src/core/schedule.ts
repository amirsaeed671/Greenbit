import { addDays, daysInMonth, parseDate, toDateStr } from './dates';
import { firstOccurrence, stepOnce } from './tasks';
import type { Recurrence, WeekStart } from './types';

/** Helpers behind the Schedule picker (due date, time, repeat and reminders in one place). */

const WD_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = (d: string) => parseDate(d).getDay();

export interface QuickDate {
  key: 'today' | 'tomorrow' | 'weekend' | 'nextWeek';
  label: string;
  date: string;
  hint: string; // short weekday, or "Mon 21" when it is more than a week away
}

/** Today, Tomorrow, This weekend (the coming Saturday) and Next week (the start of next week). */
export function quickDates(today: string, weekStartsOn: WeekStart): QuickDate[] {
  const d = dow(today);
  const toSat = (6 - d + 7) % 7 || 7; // on a Saturday, "this weekend" means the next one
  const toWeekStart = (weekStartsOn - d + 7) % 7 || 7;
  const hint = (date: string) => (date > addDays(today, 6) ? `${WD_SHORT[dow(date)]} ${parseDate(date).getDate()}` : WD_SHORT[dow(date)]);
  const list: QuickDate[] = [
    { key: 'today', label: 'Today', date: today, hint: '' },
    { key: 'tomorrow', label: 'Tomorrow', date: addDays(today, 1), hint: '' },
    { key: 'weekend', label: 'This weekend', date: addDays(today, toSat), hint: '' },
    { key: 'nextWeek', label: 'Next week', date: addDays(today, toWeekStart), hint: '' },
  ];
  return list.map((q) => ({ ...q, hint: hint(q.date) }));
}

/** The common times offered as one-tap chips. */
export const TIME_PRESETS = ['09:00', '12:00', '17:00', '20:00'];

/** Minutes before the due time offered as one-tap reminder chips. */
export const REMINDER_PRESETS = [0, 10, 30, 60, 1440];

export function reminderPresetLabel(minutes: number): string {
  if (minutes === 0) return 'At due time';
  if (minutes === 1440) return '1 day before';
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'} before`;
  return `${minutes} min before`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Reads a typed time: "9", "930", "0930", "9:30", "9.30", "9:3" (9:30), "9pm", "9:30 pm", "21:30".
 * Returns 24-hour "HH:mm", or null when it isn't a time.
 */
export function parseTimeInput(input: string): string | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d{1,4})(?:[:.h](\d{0,2}))?(a|am|p|pm)?$/.exec(s);
  if (!m) return null;
  let h: number;
  let min: number;
  if (m[2] === undefined && m[1].length > 2) {
    // "930" or "0930"
    h = Number(m[1].slice(0, -2));
    min = Number(m[1].slice(-2));
  } else {
    if (m[1].length > 2) return null;
    h = Number(m[1]);
    const mm = m[2] ?? '';
    min = mm === '' ? 0 : mm.length === 1 ? Number(mm) * 10 : Number(mm);
  }
  const ap = m[3]?.[0];
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === 'p' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** What a typed time could mean: "9:30" gives 9:30 AM and 9:30 PM; "9pm" or "21:30" just the one. */
export function timeSuggestions(input: string): string[] {
  const t = parseTimeInput(input);
  if (!t) return [];
  const h = Number(t.slice(0, 2));
  const explicit = /[ap]/i.test(input) || h === 0 || h > 12 || /^0\d/.test(input.trim());
  if (explicit) return [t];
  if (h === 12) return [t, `00:${t.slice(3)}`];
  return [t, `${pad(h + 12)}:${t.slice(3)}`];
}

export type RepeatPreset = 'never' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';

/** The simple repeat rules, for a task due on `dueDate`. */
export function repeatPresets(dueDate: string): { key: Exclude<RepeatPreset, 'custom'>; label: string; rule?: Recurrence }[] {
  const d = parseDate(dueDate);
  return [
    { key: 'never', label: 'Never' },
    { key: 'daily', label: 'Daily', rule: { freq: 'daily', interval: 1 } },
    { key: 'weekdays', label: 'Weekdays', rule: { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] } },
    { key: 'weekly', label: `Weekly on ${WD_SHORT[d.getDay()]}`, rule: { freq: 'weekly', interval: 1, byWeekday: [d.getDay()] } },
    { key: 'monthly', label: `Monthly on the ${ordinalDay(d.getDate())}`, rule: { freq: 'monthly', interval: 1, byMonthDay: d.getDate() } },
  ];
}

const ordinalDay = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;

/** Which preset chip a rule matches; anything else is "custom". */
export function repeatPresetOf(rec: Recurrence | undefined, dueDate: string | undefined): RepeatPreset {
  if (!rec) return 'never';
  if (rec.interval !== 1 || rec.until || rec.fromCompletion) return 'custom';
  const days = rec.byWeekday ? [...rec.byWeekday].sort().join() : '';
  const wd = dueDate ? String(dow(dueDate)) : '';
  if (rec.freq === 'daily') return 'daily';
  if (rec.freq === 'weekly' && days === '1,2,3,4,5') return 'weekdays';
  if (rec.freq === 'weekly' && (days === '' || days === wd)) return 'weekly';
  if (rec.freq === 'monthly' && (!rec.byMonthDay || (dueDate && rec.byMonthDay === parseDate(dueDate).getDate()))) return 'monthly';
  return 'custom';
}

/** The due date to use when a repeat rule is picked: keep the date if it fits the rule, else the next one that does. */
export function dueForRule(rule: Recurrence, dueDate: string | undefined, today: string): string {
  return firstOccurrence(rule, dueDate ?? today);
}

/** The dates a rule falls on from `dueDate` up to `to` (inclusive), for marking them on the calendar. */
export function occurrences(rec: Recurrence, dueDate: string, to: string, max = 400): string[] {
  const out: string[] = [];
  const anchor = parseDate(dueDate).getDate();
  let d = dueDate;
  for (let i = 0; i < max && d <= to && (!rec.until || d <= rec.until); i++) {
    out.push(d);
    d = stepOnce(rec, d, anchor);
  }
  return out;
}

/** A month as weeks of 7 cells, each a date or null for the padding before the 1st and after the last day. */
export function monthGrid(month: string, weekStartsOn: WeekStart): (string | null)[][] {
  const [y, m] = month.split('-').map(Number);
  const first = toDateStr(new Date(y, m - 1, 1, 12));
  const lead = (dow(first) - weekStartsOn + 7) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let i = 0; i < daysInMonth(y, m); i++) cells.push(addDays(first, i));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Weekday letters in display order for a week starting on `weekStartsOn`. */
export function weekdayLetters(weekStartsOn: WeekStart): { short: string; full: string }[] {
  const full = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = (i + weekStartsOn) % 7;
    return { short: full[d][0], full: full[d] };
  });
}
