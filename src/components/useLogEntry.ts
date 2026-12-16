import { goalProgress } from '../core/goals';
import { formatAmount } from '../core/logging';
import { periodOf } from '../core/periods';
import type { Entry, Goal, Habit, WeekStart } from '../core/types';
import { tierForVolume, tierIndex, volumeForPeriod } from '../core/volume';
import { useTable } from '../db/hooks';
import { repo } from '../db/repo';
import { useUI } from '../store/ui';

/**
 * Saves a habit entry and tells the person what it did: a celebration when it crosses a threshold or a goal
 * milestone, otherwise a toast with Undo. Shared by the log sheet and the one-tap log button.
 */
export function useLogEntry(entries: Entry[], weekStartsOn: WeekStart) {
  const today = useUI((s) => s.today);
  const celebrate = useUI((s) => s.celebrate);
  const showToast = useUI((s) => s.showToast);
  const goals = useTable<Goal>('goals') ?? [];

  return async (habit: Habit, data: { date: string; volume: number; note?: string }) => {
    const period = periodOf(data.date, habit.frequency, weekStartsOn);
    const before = volumeForPeriod(entries, habit.id, period);
    const id = await repo.addEntry({ habitId: habit.id, date: data.date, volume: data.volume, note: data.note });
    const tb = tierForVolume(before, habit);
    const ta = tierForVolume(before + data.volume, habit);
    // Goals: compare reached milestones before and after this entry.
    const after = [...entries, { id: 'new', habitId: habit.id, date: data.date, volume: data.volume }];
    let goalHit: string | null = null;
    for (const g of goals.filter((x) => x.habitId === habit.id)) {
      const b0 = goalProgress(g, habit, entries, today, weekStartsOn);
      const b1 = goalProgress(g, habit, after, today, weekStartsOn);
      if (!b0.achievedAt && b1.achievedAt) goalHit = `Goal achieved: ${g.title}`;
      else if (!goalHit) {
        const m = b1.milestones.find((x, i) => x.achievedAt && !b0.milestones[i].achievedAt);
        if (m) goalHit = `Milestone ${m.value.toLocaleString()} of ${g.target.toLocaleString()}`;
      }
    }
    if (goalHit) celebrate({ tier: 'stretch', habitName: habit.name, label: goalHit });
    else if (tierIndex(ta) > tierIndex(tb) && (ta === 'minimum' || ta === 'target' || ta === 'stretch')) celebrate({ tier: ta, habitName: habit.name });
    showToast(`Logged ${formatAmount(data.volume, habit.unit)} · ${habit.name}`, { label: 'Undo', run: () => void repo.deleteEntry(id) });
  };
}
