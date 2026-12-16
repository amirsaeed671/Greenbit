import { describe, expect, it } from 'vitest';
import { dueForRule, monthGrid, occurrences, parseTimeInput, quickDates, reminderPresetLabel, repeatPresetOf, repeatPresets, timeSuggestions, weekdayLetters } from './schedule';

describe('quickDates', () => {
  it('names today, tomorrow, the coming Saturday and next week', () => {
    // 2026-12-16 is a Wednesday
    const q = quickDates('2026-12-16', 1);
    expect(q.map((x) => [x.key, x.date, x.hint])).toEqual([
      ['today', '2026-12-16', 'Wed'],
      ['tomorrow', '2026-12-17', 'Thu'],
      ['weekend', '2026-12-19', 'Sat'],
      ['nextWeek', '2026-12-21', 'Mon'],
    ]);
  });
  it('on a Saturday, this weekend is the next one, and next week follows the week start', () => {
    const q = quickDates('2026-12-19', 0);
    expect(q.find((x) => x.key === 'weekend')!.date).toBe('2026-12-26');
    expect(q.find((x) => x.key === 'weekend')!.hint).toBe('Sat 26');
    expect(q.find((x) => x.key === 'nextWeek')!.date).toBe('2026-12-20');
  });
});

describe('parseTimeInput', () => {
  it.each([
    ['9', '09:00'],
    ['930', '09:30'],
    ['0930', '09:30'],
    ['9:30', '09:30'],
    ['9.30', '09:30'],
    ['9:3', '09:30'],
    ['9pm', '21:00'],
    ['9:30 PM', '21:30'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['21:30', '21:30'],
    ['2359', '23:59'],
  ])('%s → %s', (input, out) => expect(parseTimeInput(input)).toBe(out));
  it.each(['', 'abc', '25', '9:75', '13pm', '12345', 'noon'])('rejects %j', (input) => expect(parseTimeInput(input)).toBeNull());
});

describe('timeSuggestions', () => {
  it('offers morning and evening for an ambiguous time', () => {
    expect(timeSuggestions('9:3')).toEqual(['09:30', '21:30']);
    expect(timeSuggestions('12')).toEqual(['12:00', '00:00']);
  });
  it('offers one time when it is clear', () => {
    expect(timeSuggestions('9pm')).toEqual(['21:00']);
    expect(timeSuggestions('21:30')).toEqual(['21:30']);
    expect(timeSuggestions('0930')).toEqual(['09:30']);
    expect(timeSuggestions('x')).toEqual([]);
  });
});

describe('repeat presets', () => {
  it('builds rules from the due date', () => {
    const p = repeatPresets('2026-12-17'); // Thursday
    expect(p.map((x) => x.label)).toEqual(['Never', 'Daily', 'Weekdays', 'Weekly on Thu', 'Monthly on the 17th']);
    expect(p[3].rule).toEqual({ freq: 'weekly', interval: 1, byWeekday: [4] });
  });
  it('recognises which preset a rule is', () => {
    expect(repeatPresetOf(undefined, '2026-12-17')).toBe('never');
    expect(repeatPresetOf({ freq: 'daily', interval: 1 }, '2026-12-17')).toBe('daily');
    expect(repeatPresetOf({ freq: 'weekly', interval: 1, byWeekday: [5, 1, 2, 3, 4] }, '2026-12-17')).toBe('weekdays');
    expect(repeatPresetOf({ freq: 'weekly', interval: 1, byWeekday: [4] }, '2026-12-17')).toBe('weekly');
    expect(repeatPresetOf({ freq: 'weekly', interval: 1 }, '2026-12-17')).toBe('weekly');
    expect(repeatPresetOf({ freq: 'monthly', interval: 1, byMonthDay: 17 }, '2026-12-17')).toBe('monthly');
    expect(repeatPresetOf({ freq: 'weekly', interval: 2 }, '2026-12-17')).toBe('custom');
    expect(repeatPresetOf({ freq: 'daily', interval: 1, fromCompletion: true }, '2026-12-17')).toBe('custom');
    expect(repeatPresetOf({ freq: 'yearly', interval: 1 }, '2026-12-17')).toBe('custom');
  });
  it('moves the due date onto the rule', () => {
    // Saturday → the next weekday is Monday
    expect(dueForRule({ freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] }, '2026-12-19', '2026-12-16')).toBe('2026-12-21');
    expect(dueForRule({ freq: 'daily', interval: 1 }, undefined, '2026-12-16')).toBe('2026-12-16');
  });
  it('lists occurrences for the calendar', () => {
    expect(occurrences({ freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] }, '2026-12-17', '2026-12-23')).toEqual(['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23']);
    expect(occurrences({ freq: 'daily', interval: 1, until: '2026-12-18' }, '2026-12-17', '2026-12-31')).toEqual(['2026-12-17', '2026-12-18']);
  });
});

describe('monthGrid', () => {
  it('pads to whole weeks from the week start', () => {
    const g = monthGrid('2026-12', 1); // Dec 1 2026 is a Tuesday
    expect(g[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(g.length).toBe(5);
    expect(g[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
    expect(monthGrid('2026-12', 0)[0][2]).toBe('2026-12-01');
  });
  it('orders weekday letters from the week start', () => {
    expect(weekdayLetters(1).map((d) => d.short).join('')).toBe('MTWTFSS');
    expect(weekdayLetters(0)[0].full).toBe('Sunday');
  });
});

it('labels reminder presets', () => {
  expect([0, 10, 30, 60, 120, 1440].map(reminderPresetLabel)).toEqual(['At due time', '10 min before', '30 min before', '1 hour before', '2 hours before', '1 day before']);
});
