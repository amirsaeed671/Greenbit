import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, Habit } from '../core/types';
import { db } from '../db/db';
import { repo } from '../db/repo';
import { useUI } from '../store/ui';
import { EntrySheet } from './EntrySheet';
import { QuickLogButton } from './QuickLogButton';

const TODAY = '2026-12-16';
let habit: Habit;
const entry = (volume: number): Entry => ({ id: `e${volume}`, habitId: habit.id, date: TODAY, volume, updatedAt: `${TODAY}T08:00:00Z` });
const liveEntries = async () => (await db.entries.toArray()).filter((e) => !e.deletedAt && e.habitId === habit.id);

beforeEach(async () => {
  useUI.setState({ today: TODAY, toast: null });
  const id = await repo.addHabit({ name: 'Drink water', unit: 'glasses', frequency: 'daily', minimum: 4, target: 6, stretch: 8, plant: 'fern', createdAt: '2026-12-01' });
  habit = (await db.habits.get(id))!;
});

describe('EntrySheet', () => {
  it('starts from the last amount and previews where the log lands', () => {
    render(<EntrySheet habit={habit} date={TODAY} entries={[entry(3)]} weekStartsOn={1} onClose={() => {}} />);
    expect(screen.getByRole('spinbutton', { name: 'Amount in glasses' })).toHaveValue(3);
    expect(screen.getByRole('button', { name: 'Log 3 glasses' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('6 glasses today · target reached');
  });

  it('a milestone chip sets the amount that reaches it, in the singular for 1', () => {
    render(<EntrySheet habit={habit} date={TODAY} entries={[entry(3)]} weekStartsOn={1} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reach minimum (4)' }));
    expect(screen.getByRole('button', { name: 'Log 1 glass' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reach target/ })).toBeInTheDocument();
  });

  it('keeps the note out of the way until asked for', () => {
    render(<EntrySheet habit={habit} date={TODAY} entries={[]} weekStartsOn={1} onClose={() => {}} />);
    expect(screen.queryByLabelText('Note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '＋ Add note' }));
    expect(screen.getByLabelText('Note')).toBeInTheDocument();
  });

  it('saves, closes and offers Undo', async () => {
    const onClose = vi.fn();
    render(<EntrySheet habit={habit} date={TODAY} entries={[]} weekStartsOn={1} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '+2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log 3 glasses' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await liveEntries()).map((e) => e.volume)).toEqual([3]);
    const toast = useUI.getState().toast!;
    expect(toast.msg).toBe('Logged 3 glasses · Drink water');
    await act(async () => toast.action!.run());
    await waitFor(async () => expect(await liveEntries()).toEqual([]));
  });
});

describe('QuickLogButton', () => {
  it('logs the usual amount in one tap', async () => {
    render(<QuickLogButton habit={habit} entries={[entry(2)]} weekStartsOn={1} onMore={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log 2 glasses of Drink water' }));
    await waitFor(async () => expect((await liveEntries()).map((e) => e.volume)).toEqual([2]));
    expect(useUI.getState().toast?.action?.label).toBe('Undo');
  });

  it('right-click (or press and hold) opens the full sheet instead', async () => {
    const onMore = vi.fn();
    render(<QuickLogButton habit={habit} entries={[]} weekStartsOn={1} onMore={onMore} />);
    const btn = screen.getByRole('button', { name: 'Log 1 glass of Drink water' });
    fireEvent.contextMenu(btn);
    fireEvent.click(btn);
    expect(onMore).toHaveBeenCalledTimes(1);
    expect(await liveEntries()).toEqual([]);
  });
});
