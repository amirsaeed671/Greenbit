import { useRef } from 'react';
import { defaultAmount, formatAmount } from '../core/logging';
import type { Entry, Habit, WeekStart } from '../core/types';
import { useUI } from '../store/ui';
import { useLogEntry } from './useLogEntry';

const HOLD_MS = 450;

/**
 * Logs the habit's usual amount in one tap (with Undo in the toast). Press and hold, or right-click,
 * to open the full log sheet instead.
 */
export function QuickLogButton({ habit, entries, weekStartsOn, onMore }: { habit: Habit; entries: Entry[]; weekStartsOn: WeekStart; onMore: () => void }) {
  const today = useUI((s) => s.today);
  const log = useLogEntry(entries, weekStartsOn);
  const amount = defaultAmount(entries, habit.id);
  const timer = useRef<number>();
  const held = useRef(false);

  const start = () => {
    held.current = false;
    timer.current = window.setTimeout(() => {
      held.current = true;
      onMore();
    }, HOLD_MS);
  };
  const stop = () => window.clearTimeout(timer.current);

  return (
    <button
      type="button"
      className="btn small quick-log"
      aria-label={`Log ${formatAmount(amount, habit.unit)} of ${habit.name}`}
      title="Tap to log · hold for more"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => {
        e.preventDefault();
        stop();
        if (!held.current) onMore();
        held.current = true;
      }}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        void log(habit, { date: today, volume: amount });
      }}
    >
      +{amount.toLocaleString()}
    </button>
  );
}
