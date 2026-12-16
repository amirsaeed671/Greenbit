import { useMemo, useRef, useState } from 'react';
import { addDays, addMonths } from '../../core/dates';
import { parseQuickAdd } from '../../core/quickadd';
import { dueForRule, occurrences, quickDates, REMINDER_PRESETS, reminderPresetLabel, repeatPresetOf, repeatPresets, TIME_PRESETS, weekdayLetters } from '../../core/schedule';
import { describeRecurrence, firstOccurrence } from '../../core/tasks';
import type { Recurrence, Reminder, WeekStart } from '../../core/types';
import { uid } from '../../db/repo';
import { MonthCalendar } from '../ui/MonthCalendar';
import { TimeInput } from '../ui/TimeInput';
import { dueLabel, formatTime } from './format';

export interface Schedule {
  dueDate?: string;
  dueTime?: string;
  recurrence?: Recurrence;
  reminders: Reminder[];
}

interface Props {
  value: Schedule;
  onChange: (patch: Partial<Schedule>) => void;
  today: string;
  weekStartsOn: WeekStart;
  /** Quick add only picks a date and time; repeat and reminders come from the typed text there. */
  withRepeat?: boolean;
  withReminders?: boolean;
  onDone: () => void;
}

const FREQ_UNIT = { daily: ['day', 'days'], weekly: ['week', 'weeks'], monthly: ['month', 'months'], yearly: ['year', 'years'] } as const;

/** Due date, time, repeat and reminders in one panel: type it, tap a shortcut, or pick from the calendar. */
export function SchedulePicker({ value, onChange, today, weekStartsOn, withRepeat = true, withReminders = true, onDone }: Props) {
  const { dueDate, dueTime, recurrence: rec, reminders } = value;
  const [typed, setTyped] = useState('');
  const [otherTime, setOtherTime] = useState(false);
  const [custom, setCustom] = useState(false);
  const [absOpen, setAbsOpen] = useState(false);
  const [absDay, setAbsDay] = useState<string>('');
  const timeBox = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => (typed.trim() ? parseQuickAdd(typed, today, { weekStartsOn }) : null), [typed, today, weekStartsOn]);
  const understood = parsed && (parsed.dueDate || parsed.dueTime || parsed.recurrence) ? parsed : null;
  const preset = repeatPresetOf(rec, dueDate);
  const marked = useMemo(() => (rec && dueDate ? new Set(occurrences(rec, dueDate, addDays(dueDate, 400))) : undefined), [rec, dueDate]);

  const applyTyped = () => {
    if (!understood) return;
    const patch: Partial<Schedule> = {};
    if (understood.recurrence) {
      patch.recurrence = understood.recurrence;
      patch.dueDate = understood.dueDate ?? firstOccurrence(understood.recurrence, today);
    } else if (understood.dueDate) patch.dueDate = understood.dueDate;
    if (understood.dueTime) {
      patch.dueTime = understood.dueTime;
      if (!patch.dueDate && !dueDate) patch.dueDate = today;
    }
    if (withReminders && understood.remindMinutesBefore !== undefined && (understood.dueTime ?? dueTime))
      patch.reminders = [...reminders, { id: uid(), type: 'relative', minutesBefore: understood.remindMinutesBefore }];
    onChange(patch);
    setTyped('');
  };

  const pickDate = (d: string) => {
    const patch: Partial<Schedule> = { dueDate: d };
    // A rule tied to the old date ("Weekly on Thu", "Monthly on the 17th") follows the new one.
    if (rec && (preset === 'weekly' || preset === 'monthly')) patch.recurrence = repeatPresets(d).find((p) => p.key === preset)!.rule;
    onChange(patch);
  };
  const setTime = (t: string | undefined) => onChange({ dueTime: t, ...(t && !dueDate ? { dueDate: today } : {}) });
  const setRule = (r: Recurrence | undefined) => onChange(r ? { recurrence: r, dueDate: dueForRule(r, dueDate, today) } : { recurrence: undefined });
  const hasRelative = (m: number) => reminders.some((r) => r.type === 'relative' && r.minutesBefore === m);
  const toggleRelative = (m: number) =>
    onChange({ reminders: hasRelative(m) ? reminders.filter((r) => !(r.type === 'relative' && r.minutesBefore === m)) : [...reminders, { id: uid(), type: 'relative', minutesBefore: m }] });
  const extraRelative = reminders.filter((r): r is Extract<Reminder, { type: 'relative' }> => r.type === 'relative' && !REMINDER_PRESETS.includes(r.minutesBefore));
  const absolute = reminders.filter((r): r is Extract<Reminder, { type: 'absolute' }> => r.type === 'absolute');

  const preview = understood
    ? [understood.dueDate && dueLabel(understood.dueDate, today).text, understood.dueTime && formatTime(understood.dueTime), understood.recurrence && describeRecurrence(understood.recurrence)].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="sched">
      <div className="sched-type">
        <input
          aria-label="Type a date"
          placeholder="Type a date: tomorrow 9am, every mon…"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyTyped();
            }
          }}
        />
        {typed.trim() && (
          <button type="button" className="sched-parsed" disabled={!understood} onClick={applyTyped}>
            {understood ? `${preview} ↵` : 'Not a date'}
          </button>
        )}
      </div>

      <div className="pill-row sched-quick" role="group" aria-label="Quick dates">
        {quickDates(today, weekStartsOn).map((q) => (
          <button key={q.key} type="button" className="pill" aria-pressed={dueDate === q.date} onClick={() => pickDate(q.date)}>
            {q.label} <span className="pill-hint">{q.hint}</span>
          </button>
        ))}
        {dueDate && (
          <button type="button" className="pill ghost" onClick={() => onChange({ dueDate: undefined, dueTime: undefined, recurrence: undefined })}>
            No date
          </button>
        )}
      </div>

      <MonthCalendar value={dueDate} onPick={pickDate} today={today} weekStartsOn={weekStartsOn} marked={marked} />

      <section className="sched-sec sched-time" aria-label="Time" ref={timeBox}>
        <h4>Time</h4>
        <div className="pill-row">
          <button type="button" className="pill ghost" aria-pressed={!dueTime} onClick={() => setTime(undefined)}>
            No time
          </button>
          {TIME_PRESETS.map((t) => (
            <button key={t} type="button" className="pill" aria-pressed={dueTime === t} onClick={() => setTime(t)}>
              {formatTime(t)}
            </button>
          ))}
          {dueTime && !TIME_PRESETS.includes(dueTime) && !otherTime && (
            <button type="button" className="pill" aria-pressed onClick={() => setOtherTime(true)}>
              {formatTime(dueTime)}
            </button>
          )}
          <button type="button" className="pill" aria-expanded={otherTime} onClick={() => setOtherTime((o) => !o)}>
            Other…
          </button>
        </div>
        {otherTime && <TimeInput label="Due time" value={dueTime} onChange={(t) => setTime(t)} autoFocus />}
      </section>

      {withRepeat && (
        <section className="sched-sec sched-repeat" aria-label="Repeat">
          <h4>Repeat</h4>
          <div className="pill-row">
            {repeatPresets(dueDate ?? today).map((p) => (
              <button key={p.key} type="button" className="pill" aria-pressed={preset === p.key && !custom} onClick={() => (setCustom(false), setRule(p.rule))}>
                {p.label}
              </button>
            ))}
            <button type="button" className="pill" aria-pressed={preset === 'custom' || custom} aria-expanded={custom} onClick={() => setCustom((c) => !c)}>
              Custom…
            </button>
          </div>
          {(custom || preset === 'custom') && <CustomRepeat rec={rec} dueDate={dueDate ?? today} weekStartsOn={weekStartsOn} onChange={setRule} />}
          {rec && <p className="muted small sched-note">{describeRecurrence(rec)}</p>}
        </section>
      )}

      {withReminders && (
        <section className="sched-sec sched-remind" aria-label="Reminders">
          <h4>Remind me</h4>
          <div className="pill-row">
            {REMINDER_PRESETS.map((m) => (
              <button key={m} type="button" className="pill" aria-pressed={hasRelative(m)} disabled={!dueTime && !hasRelative(m)} onClick={() => toggleRelative(m)}>
                {m === 0 && dueTime ? `At ${formatTime(dueTime)}` : reminderPresetLabel(m).replace(' before', '')}
              </button>
            ))}
            {extraRelative.map((r) => (
              <button key={r.id} type="button" className="pill" aria-pressed onClick={() => onChange({ reminders: reminders.filter((x) => x.id !== r.id) })}>
                {reminderPresetLabel(r.minutesBefore).replace(' before', '')}
              </button>
            ))}
            <button type="button" className="pill" aria-expanded={absOpen} onClick={() => setAbsOpen((o) => !o)}>
              At a set time…
            </button>
          </div>
          {!dueTime && (
            <p className="hint small">
              Reminders before the due time need a time.{' '}
              <button type="button" className="linklike" onClick={() => (setOtherTime(true), timeBox.current?.scrollIntoView({ block: 'center' }))}>
                Set a time
              </button>
            </p>
          )}
          {absolute.length > 0 && (
            <ul className="sched-abs">
              {absolute.map((r) => (
                <li key={r.id}>
                  {dueLabel(r.at.slice(0, 10), today).text}, {formatTime(r.at.slice(11))}
                  <button type="button" className="linklike" aria-label={`Remove reminder ${r.at}`} onClick={() => onChange({ reminders: reminders.filter((x) => x.id !== r.id) })}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          {absOpen && (
            <div className="sched-absform">
              <div className="pill-row" role="group" aria-label="Remind on">
                {[
                  ['Today', today],
                  ['Tomorrow', addDays(today, 1)],
                  ...(dueDate && dueDate > addDays(today, 1) ? [['On due date', dueDate]] : []),
                ].map(([l, d]) => (
                  <button key={d} type="button" className="pill" aria-pressed={(absDay || today) === d} onClick={() => setAbsDay(d)}>
                    {l}
                  </button>
                ))}
              </div>
              <TimeInput
                label="Remind at"
                onChange={(t) => {
                  onChange({ reminders: [...reminders, { id: uid(), type: 'absolute', at: `${absDay || today}T${t}` }] });
                  setAbsOpen(false);
                }}
              />
            </div>
          )}
        </section>
      )}

      <button type="button" className="btn primary sched-done" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function CustomRepeat({ rec, dueDate, weekStartsOn, onChange }: { rec?: Recurrence; dueDate: string; weekStartsOn: WeekStart; onChange: (r: Recurrence) => void }) {
  const r: Recurrence = rec ?? { freq: 'weekly', interval: 1 };
  const freqs = Object.keys(FREQ_UNIT) as Recurrence['freq'][];
  return (
    <div className="sched-custom">
      <div className="row small">
        Every
        <input type="number" min={1} max={99} aria-label="Repeat interval" value={r.interval} onChange={(e) => onChange({ ...r, interval: Math.max(1, Number(e.target.value) || 1) })} />
        <span className="seg-mini" role="group" aria-label="Repeat unit">
          {freqs.map((f) => (
            <button key={f} type="button" aria-pressed={r.freq === f} onClick={() => onChange({ freq: f, interval: r.interval, fromCompletion: r.fromCompletion, until: r.until })}>
              {FREQ_UNIT[f][r.interval === 1 ? 0 : 1]}
            </button>
          ))}
        </span>
      </div>
      {r.freq === 'weekly' && (
        <div className="weekday-picker" role="group" aria-label="Repeat on">
          {weekdayLetters(weekStartsOn).map(({ short, full }) => {
            const i = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(full);
            const on = r.byWeekday?.includes(i) ?? false;
            return (
              <button
                key={full}
                type="button"
                aria-pressed={on}
                aria-label={full}
                onClick={() => {
                  const days = on ? (r.byWeekday ?? []).filter((x) => x !== i) : [...(r.byWeekday ?? []), i].sort();
                  onChange({ ...r, byWeekday: days.length ? days : undefined });
                }}
              >
                {short}
              </button>
            );
          })}
        </div>
      )}
      {r.freq === 'monthly' && (
        <label className="row small">
          On day
          <input type="number" min={1} max={31} aria-label="Day of month" placeholder={String(Number(dueDate.slice(8)))} value={r.byMonthDay ?? ''} onChange={(e) => onChange({ ...r, byMonthDay: Number(e.target.value) || undefined })} />
        </label>
      )}
      <label className="row small">
        <input type="checkbox" checked={!!r.fromCompletion} onChange={(e) => onChange({ ...r, fromCompletion: e.target.checked || undefined })} />
        Count from when I complete it
      </label>
      <div className="row small">
        Ends
        <span className="seg-mini" role="group" aria-label="Ends">
          <button type="button" aria-pressed={!r.until} onClick={() => onChange({ ...r, until: undefined })}>
            Never
          </button>
          {[1, 3, 6, 12].map((m) => {
            const until = addMonths(dueDate, m);
            return (
              <button key={m} type="button" aria-pressed={r.until === until} onClick={() => onChange({ ...r, until })}>
                {m < 12 ? `${m} mo` : '1 yr'}
              </button>
            );
          })}
        </span>
      </div>
      {r.until && <p className="muted small">Last one on or before {dueLabel(r.until, dueDate).text}</p>}
    </div>
  );
}
