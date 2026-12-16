import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SchedulePicker, type Schedule } from './SchedulePicker';

const TODAY = '2026-12-16'; // Wednesday

function Harness({ initial, spy }: { initial: Schedule; spy?: (p: Partial<Schedule>) => void }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <SchedulePicker
        value={v}
        today={TODAY}
        weekStartsOn={1}
        onChange={(p) => {
          spy?.(p);
          setV((x) => ({ ...x, ...p }));
        }}
        onDone={() => {}}
      />
      <output data-testid="state">{JSON.stringify(v)}</output>
    </>
  );
}
const state = () => JSON.parse(screen.getByTestId('state').textContent!) as Schedule;

describe('SchedulePicker', () => {
  it('sets the date from a shortcut or the calendar', () => {
    render(<Harness initial={{ reminders: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Tomorrow/ }));
    expect(state().dueDate).toBe('2026-12-17');
    fireEvent.click(screen.getByRole('button', { name: 'Thursday, December 24' }));
    expect(state().dueDate).toBe('2026-12-24');
  });

  it('applies typed text: date, time and repeat', () => {
    render(<Harness initial={{ reminders: [] }} />);
    const box = screen.getByRole('textbox', { name: 'Type a date' });
    fireEvent.change(box, { target: { value: 'every weekday 9am' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(state()).toMatchObject({ dueDate: TODAY, dueTime: '09:00', recurrence: { freq: 'weekly', byWeekday: [1, 2, 3, 4, 5] } });
    expect(box).toHaveValue('');
  });

  it('picking a time without a date also dates it today', () => {
    render(<Harness initial={{ reminders: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: '5:00 PM' }));
    expect(state()).toMatchObject({ dueDate: TODAY, dueTime: '17:00' });
  });

  it('repeat presets follow the date, and "Weekdays" moves a Saturday to Monday', () => {
    render(<Harness initial={{ dueDate: '2026-12-19', reminders: [] }} />);
    expect(screen.getByRole('button', { name: 'Weekly on Sat' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Weekdays' }));
    expect(state().dueDate).toBe('2026-12-21');
    fireEvent.click(screen.getByRole('button', { name: 'Never' }));
    expect(state().recurrence).toBeUndefined();
  });

  it('a weekly rule moves with the date', () => {
    render(<Harness initial={{ dueDate: '2026-12-17', recurrence: { freq: 'weekly', interval: 1, byWeekday: [4] }, reminders: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Monday, December 21' }));
    expect(state().recurrence).toEqual({ freq: 'weekly', interval: 1, byWeekday: [1] });
  });

  it('reminder presets need a due time, then toggle on and off', () => {
    const spy = vi.fn();
    render(<Harness initial={{ dueDate: TODAY, reminders: [] }} spy={spy} />);
    expect(screen.getByRole('button', { name: '30 min' })).toBeDisabled();
    expect(screen.getByText(/need a time/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '9:00 AM' }));
    const thirty = screen.getByRole('button', { name: '30 min' });
    fireEvent.click(thirty);
    expect(state().reminders).toMatchObject([{ type: 'relative', minutesBefore: 30 }]);
    expect(thirty).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(thirty);
    expect(state().reminders).toEqual([]);
  });

  it('custom repeat edits the interval and unit', () => {
    render(<Harness initial={{ dueDate: TODAY, recurrence: { freq: 'daily', interval: 1 }, reminders: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Custom…' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Repeat interval' }), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'weeks' }));
    expect(state().recurrence).toMatchObject({ freq: 'weekly', interval: 2 });
    expect(screen.getAllByText('Every 2 weeks').length).toBeGreaterThan(0);
  });
});
