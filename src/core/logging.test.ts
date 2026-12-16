import { describe, expect, it } from 'vitest';
import { defaultAmount, formatAmount, milestonesAhead, quickAmounts, unitFor } from './logging';
import type { Entry } from './types';

const e = (date: string, volume: number, habitId = 'h'): Entry => ({ id: `${date}${volume}`, habitId, date, volume });

describe('defaultAmount', () => {
  it('repeats the latest entry, else 1', () => {
    expect(defaultAmount([], 'h')).toBe(1);
    expect(defaultAmount([e('2026-12-10', 20), e('2026-12-14', 10), e('2026-12-12', 30), e('2026-12-15', 99, 'other')], 'h')).toBe(10);
    expect(defaultAmount([{ ...e('2026-12-15', 1), updatedAt: '2026-12-15T10:00:00Z' }, { ...e('2026-12-15', 2), updatedAt: '2026-12-15T08:00:00Z' }], 'h')).toBe(1);
    expect(defaultAmount([{ ...e('2026-12-15', 5), deletedAt: '2026-12-15T00:00:00Z' }], 'h')).toBe(1);
  });
});

it('sizes quick amounts to the habit', () => {
  expect(quickAmounts({ stretch: 8 })).toEqual([1, 2, 5]);
  expect(quickAmounts({ stretch: 40 })).toEqual([1, 5, 10]);
  expect(quickAmounts({ stretch: 10000 })).toEqual([10, 25, 50]);
});

describe('milestonesAhead', () => {
  const h = { minimum: 4, target: 6, stretch: 8 };
  it('lists thresholds still ahead with what reaches them', () => {
    expect(milestonesAhead(h, 3)).toEqual([
      { tier: 'minimum', value: 4, add: 1 },
      { tier: 'target', value: 6, add: 3 },
      { tier: 'stretch', value: 8, add: 5 },
    ]);
    expect(milestonesAhead(h, 6)).toEqual([{ tier: 'stretch', value: 8, add: 2 }]);
    expect(milestonesAhead(h, 9)).toEqual([]);
  });
  it('shows equal thresholds once and rounds decimals', () => {
    expect(milestonesAhead({ minimum: 1, target: 1, stretch: 2 }, 0).map((m) => m.tier)).toEqual(['minimum', 'stretch']);
    expect(milestonesAhead({ minimum: 0.5, target: 1, stretch: 1.5 }, 0.2)[0].add).toBe(0.3);
  });
});

describe('unitFor', () => {
  it.each([
    [1, 'glasses', 'glass'],
    [1, 'pages', 'page'],
    [1, 'minutes', 'minute'],
    [1, 'stories', 'story'],
    [1, 'dishes', 'dish'],
    [1, 'km', 'km'],
    [1, 'reps', 'rep'],
    [1, 'press', 'press'],
    [1, 'bus', 'bus'],
    [2, 'glasses', 'glasses'],
    [0.5, 'glasses', 'glasses'],
  ])('%s %s → %s', (n, unit, out) => expect(unitFor(n, unit)).toBe(out));
  it('formats amounts', () => expect(formatAmount(1, 'glasses')).toBe('1 glass'));
});
