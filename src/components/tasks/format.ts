import { format } from 'date-fns';
import { addDays, parseDate } from '../../core/dates';
import { describeRecurrence, reminderTime } from '../../core/tasks';
import type { Task } from '../../core/types';

export type DueTone = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';

export function dueLabel(date: string, today: string, time?: string): { text: string; tone: DueTone } {
  const t = time ? ` ${formatTime(time)}` : '';
  if (date < today) {
    if (date === addDays(today, -1)) return { text: `Yesterday${t}`, tone: 'overdue' };
    return { text: `${format(parseDate(date), date.slice(0, 4) === today.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy')}${t}`, tone: 'overdue' };
  }
  if (date === today) return { text: `Today${t}`, tone: 'today' };
  if (date === addDays(today, 1)) return { text: `Tomorrow${t}`, tone: 'tomorrow' };
  if (date <= addDays(today, 6)) return { text: `${format(parseDate(date), 'EEEE')}${t}`, tone: 'week' };
  return { text: `${format(parseDate(date), date.slice(0, 4) === today.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy')}${t}`, tone: 'later' };
}

/** Stored 24-hour "HH:mm" shown as a 12-hour time with AM/PM (e.g. "18:05" → "6:05 PM"). */
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const { hour, period } = to12h(h);
  return `${hour}:${String(m).padStart(2, '0')} ${period}`;
}

export const to12h = (h: number): { hour: number; period: 'AM' | 'PM' } => ({ hour: h % 12 === 0 ? 12 : h % 12, period: h < 12 ? 'AM' : 'PM' });
export const to24h = (hour: number, period: 'AM' | 'PM') => (hour % 12) + (period === 'PM' ? 12 : 0);

export const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * The schedule in one sentence, shown under the task's chips:
 * "Due Thu, Dec 17 at 9:00 AM, then every weekday. Reminder at 8:30 AM."
 */
export function scheduleSummary(task: Pick<Task, 'dueDate' | 'dueTime' | 'recurrence' | 'reminders'>): string {
  if (!task.dueDate) {
    const abs = task.reminders.filter((r) => r.type === 'absolute');
    return abs.length ? `No due date. ${remindersText(task)}` : 'No due date yet.';
  }
  let s = `Due ${format(parseDate(task.dueDate), 'EEE, MMM d')}${task.dueTime ? ` at ${formatTime(task.dueTime)}` : ''}`;
  if (task.recurrence) s += `, then ${describeRecurrence(task.recurrence).replace(/^Every!?/, (m) => m.toLowerCase())}`;
  s += '.';
  const r = remindersText(task);
  return r ? `${s} ${r}` : s;
}

function remindersText(task: Pick<Task, 'dueDate' | 'dueTime' | 'reminders'>): string {
  if (!task.reminders.length) return '';
  const times = task.reminders
    .map((r) => reminderTime(task, r))
    .filter((t): t is string => !!t)
    .sort()
    .map((t) => (t.slice(0, 10) === task.dueDate ? formatTime(t.slice(11)) : `${format(parseDate(t.slice(0, 10)), 'EEE, MMM d')}, ${formatTime(t.slice(11))}`));
  const waiting = task.reminders.length - times.length;
  const parts: string[] = [];
  if (times.length) parts.push(`${times.length === 1 ? 'Reminder' : 'Reminders'} at ${times.join(' and ')}.`);
  if (waiting) parts.push(`${waiting === 1 ? 'A reminder waits' : `${waiting} reminders wait`} for a due time.`);
  return parts.join(' ');
}
