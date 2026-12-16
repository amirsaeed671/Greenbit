import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultAmount, formatAmount, milestonesAhead, quickAmounts, roundAmount, unitFor } from '../core/logging';
import { periodOf } from '../core/periods';
import type { Entry, Habit, WeekStart } from '../core/types';
import { tierForVolume, volumeForPeriod } from '../core/volume';
import { repo } from '../db/repo';
import { useUI } from '../store/ui';
import { formatLong, PERIOD_NOUN, THIS_PERIOD } from './format';
import { IconMinus, IconPlus } from './Icons';
import { Sheet } from './Sheet';
import { dueLabel } from './tasks/format';
import { MonthCalendar } from './ui/MonthCalendar';
import { Popover } from './ui/Popover';
import { useLogEntry } from './useLogEntry';

interface Props {
  habit: Habit | null;
  date: string;
  entries: Entry[];
  weekStartsOn: WeekStart;
  onClose: () => void;
}

const TIER_NAME = { minimum: 'minimum', target: 'target', stretch: 'stretch' } as const;

export function EntrySheet({ habit, date: initialDate, entries, weekStartsOn, onClose }: Props) {
  const today = useUI((s) => s.today);
  const log = useLogEntry(entries, weekStartsOn);
  const [amount, setAmount] = useState('1');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [date, setDate] = useState(initialDate);
  const [dateOpen, setDateOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; volume: string } | null>(null);
  const [error, setError] = useState('');
  const dateChip = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setAmount(String(habit ? defaultAmount(entries, habit.id) : 1));
    setNote('');
    setNoteOpen(false);
    setDate(initialDate);
    setEditing(null);
    setError('');
    // Only when another habit or day is opened, not on every new entry.
  }, [habit?.id, initialDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const dayEntries = useMemo(() => (habit ? entries.filter((e) => e.habitId === habit.id && e.date === date) : []), [entries, habit, date]);

  if (!habit) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;

  const n = Number(amount);
  const valid = Number.isFinite(n) && n > 0 && date <= today;
  const period = periodOf(date, habit.frequency, weekStartsOn);
  const current = volumeForPeriod(entries, habit.id, period);
  const next = roundAmount(current + (Number.isFinite(n) && n > 0 ? n : 0));
  const max = Math.max(habit.stretch, next) * 1.05;
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const tierAfter = tierForVolume(next, habit);
  const tierNow = tierForVolume(current, habit);
  const reached = tierAfter !== tierNow && tierAfter in TIER_NAME ? ` · ${TIER_NAME[tierAfter as keyof typeof TIER_NAME]} reached` : '';
  const periodWord = date === today ? THIS_PERIOD[habit.frequency] : habit.frequency === 'daily' ? `on ${formatLong(date)}` : `that ${PERIOD_NOUN[habit.frequency][0]}`;
  const step = (d: number) => setAmount(String(Math.max(d < 0 ? 1 : 0, roundAmount((Number(amount) || 0) + d))));

  const save = async () => {
    if (!valid) {
      setError(date > today ? 'You can’t log entries in the future.' : 'Enter an amount greater than 0.');
      return;
    }
    await log(habit, { date, volume: n, note: note.trim() || undefined });
    onClose();
  };

  const saveEdit = async () => {
    if (!editing) return;
    const v = Number(editing.volume);
    if (!(v > 0)) return setError('Enter an amount greater than 0.');
    await repo.updateEntry(editing.id, { volume: v });
    setEditing(null);
  };

  return (
    <Sheet open title={habit.name} onClose={onClose}>
      <form
        className="log-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="log-head">
          <span className="muted">
            {formatAmount(current, habit.unit)} of {habit.target} {periodWord}
          </span>
          <button ref={dateChip} type="button" className="pill" aria-haspopup="dialog" aria-expanded={dateOpen} aria-label={`Date: ${formatLong(date)}`} onClick={() => setDateOpen((o) => !o)}>
            {dueLabel(date, today).text}
            <svg className="prop-ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </div>
        <Popover open={dateOpen} onClose={() => setDateOpen(false)} anchor={dateChip} label="Log for which day" width={300}>
          <div className="sched">
            <MonthCalendar
              value={date}
              today={today}
              weekStartsOn={weekStartsOn}
              max={today}
              onPick={(d) => {
                setDate(d);
                setDateOpen(false);
                dateChip.current?.focus();
              }}
            />
          </div>
        </Popover>

        <div className="log-amount">
          <button type="button" className="btn icon-btn round" aria-label="Decrease" onClick={() => step(-1)}>
            <IconMinus width={22} height={22} />
          </button>
          <label className="log-amount-val">
            <input
              aria-label={`Amount in ${habit.unit}`}
              inputMode="decimal"
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setError('');
              }}
            />
            <span className="muted">{unitFor(n, habit.unit)}</span>
          </label>
          <button type="button" className="btn icon-btn round" aria-label="Increase" onClick={() => step(1)}>
            <IconPlus width={22} height={22} />
          </button>
        </div>

        <div className="log-bar" aria-hidden="true">
          <div className="log-track">
            <div className="log-fill" style={{ width: pct(current) }} />
            <div className="log-add" style={{ left: pct(current), width: `calc(${pct(next)} - ${pct(current)})` }} />
            {(['minimum', 'target', 'stretch'] as const).map((t) => (
              <span key={t} className="tick" style={{ left: pct(habit[t]) }} />
            ))}
          </div>
          <div className="log-legend">
            {(['minimum', 'target', 'stretch'] as const).map((t) => (
              <span key={t} style={{ left: pct(habit[t]) }}>
                {t === 'minimum' ? 'min' : t} {habit[t]}
              </span>
            ))}
          </div>
        </div>
        <p className="log-after" role="status">
          → {formatAmount(next, habit.unit)} {periodWord}
          {reached}
        </p>

        <div className="pill-row" role="group" aria-label="Quick amounts">
          {quickAmounts(habit).map((p) => (
            <button key={p} type="button" className="pill" onClick={() => step(p)}>
              +{p}
            </button>
          ))}
          {milestonesAhead(habit, current).map((m) => (
            <button key={m.tier} type="button" className="pill" aria-pressed={n === m.add} onClick={() => setAmount(String(m.add))}>
              Reach {m.tier} ({m.value})
            </button>
          ))}
        </div>

        {noteOpen ? (
          <div className="field">
            <label htmlFor="entry-note">Note</label>
            <input id="entry-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus />
          </div>
        ) : (
          <button type="button" className="linklike" onClick={() => setNoteOpen(true)}>
            ＋ Add note
          </button>
        )}

        {error && (
          <p className="error" role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>
            {error}
          </p>
        )}
        <button className="btn primary log-submit" type="submit">
          Log {Number.isFinite(n) && n > 0 ? formatAmount(n, habit.unit) : habit.unit}
        </button>
      </form>

      {dayEntries.length > 0 && (
        <section className="log-entries">
          <h3>{date === today ? 'Earlier today' : `On ${formatLong(date)}`}</h3>
          <ul className="entry-list">
            {dayEntries.map((e) => (
              <li key={e.id}>
                {editing?.id === e.id ? (
                  <>
                    <input
                      aria-label="Edit amount"
                      type="number"
                      min="0"
                      step="any"
                      value={editing.volume}
                      onChange={(ev) => setEditing({ id: e.id, volume: ev.target.value })}
                      style={{ width: 90, minHeight: 36, borderRadius: 8, border: '1px solid var(--border)', padding: '0 8px' }}
                    />
                    <span className="spacer" />
                    <button className="btn small primary" onClick={() => void saveEdit()}>
                      Save
                    </button>
                    <button className="btn small ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <strong>{formatAmount(e.volume, habit.unit)}</strong>
                    {e.note && <span className="muted small">“{e.note}”</span>}
                    <span className="spacer" />
                    <button className="btn small ghost" onClick={() => setEditing({ id: e.id, volume: String(e.volume) })}>
                      Edit
                    </button>
                    <button className="btn small ghost" onClick={() => void repo.deleteEntry(e.id)} aria-label={`Delete entry of ${formatAmount(e.volume, habit.unit)}`}>
                      Delete
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}
