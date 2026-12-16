import { describe, expect, it } from 'vitest';
import { scheduleSummary } from './format';

describe('scheduleSummary', () => {
  it('says when there is no date', () => {
    expect(scheduleSummary({ reminders: [] })).toBe('No due date yet.');
    expect(scheduleSummary({ reminders: [{ id: 'r', type: 'absolute', at: '2026-12-18T08:00' }] })).toBe('No due date. Reminder at Fri, Dec 18, 8:00 AM.');
  });
  it('describes the date, time, repeat and reminders', () => {
    expect(
      scheduleSummary({
        dueDate: '2026-12-17',
        dueTime: '09:00',
        recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] },
        reminders: [{ id: 'r', type: 'relative', minutesBefore: 30 }],
      }),
    ).toBe('Due Thu, Dec 17 at 9:00 AM, then every weekday. Reminder at 8:30 AM.');
  });
  it('notes reminders that need a due time, and ones on another day', () => {
    expect(scheduleSummary({ dueDate: '2026-12-17', reminders: [{ id: 'r', type: 'relative', minutesBefore: 30 }] })).toBe('Due Thu, Dec 17. A reminder waits for a due time.');
    expect(scheduleSummary({ dueDate: '2026-12-17', dueTime: '09:00', reminders: [{ id: 'r', type: 'relative', minutesBefore: 1440 }, { id: 's', type: 'relative', minutesBefore: 0 }] })).toBe(
      'Due Thu, Dec 17 at 9:00 AM. Reminders at Wed, Dec 16, 9:00 AM and 9:00 AM.',
    );
  });
});
