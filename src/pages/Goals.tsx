import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import { parseDate } from '../core/dates';
import { GOAL_LIMITS, goalsSummary, setVacation, taskGoalsOf } from '../core/taskGoals';
import type { TaskGoals } from '../core/types';
import { useSettings, useTaskData } from '../db/hooks';
import { repo } from '../db/repo';
import { useUI } from '../store/ui';
import { Switch } from '../components/Switch';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A ring showing how much of a goal is done. */
function Ring({ done, goal, size = 112 }: { done: number; goal: number; size?: number }) {
  const r = size / 2 - 9;
  const c = 2 * Math.PI * r;
  const frac = Math.min(1, goal ? done / goal : 0);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="goal-ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--tier-none)" strokeWidth="10" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--brand)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${c * frac} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray 0.4s ease' }}
      />
      <text x="50%" y="47%" textAnchor="middle" className="goal-ring-num">{done}</text>
      <text x="50%" y="66%" textAnchor="middle" className="goal-ring-of">of {goal}</text>
    </svg>
  );
}

/** A goal number with − and + (typing works too). */
function Stepper({ value, min, max, label, onChange }: { value: number; min: number; max: number; label: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (n: number) => {
    const v = Math.max(min, Math.min(max, Math.round(n)));
    setText(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="btn small" aria-label={`Fewer (${label})`} disabled={value <= min} onClick={() => commit(value - 1)}>−</button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        onBlur={() => commit(Number(text) || value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <button type="button" className="btn small" aria-label={`More (${label})`} disabled={value >= max} onClick={() => commit(value + 1)}>+</button>
    </div>
  );
}

export default function Goals() {
  const settings = useSettings();
  const { tasks } = useTaskData();
  const today = useUI((s) => s.today);
  const goals = taskGoalsOf(settings);
  const s = goalsSummary(tasks, settings, today);
  const save = (change: Partial<TaskGoals>) => void repo.updateSettings({ taskGoals: { ...goals, ...change } });
  const order = settings.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
  const maxDay = Math.max(goals.daily, ...s.days.map((d) => d.count), 1);

  return (
    <div className="page stack">
      <h1>Goals</h1>

      {goals.enabled && (
        <section className="card stack" aria-label="Progress">
          {s.vacation && <p className="banner" role="note">🏝️ Vacation mode is on, so your streaks are paused.</p>}
          <div className="goal-overview">
            <div className="goal-today">
              <Ring done={s.today.done} goal={s.today.goal} />
              <div>
                <h2>Today</h2>
                <p className="muted small">
                  {s.today.met ? 'Daily goal reached 🌸' : s.today.rest ? 'A day off: no pressure' : `${plural(s.today.goal - s.today.done, 'task')} to go`}
                </p>
              </div>
            </div>
            <div className="goal-stats">
              <div><strong>{plural(s.dailyStreak, 'day')}</strong><span className="muted small">Daily streak</span><span className="muted small">Best: {plural(s.bestDailyStreak, 'day')}</span></div>
              <div><strong>{plural(s.weeklyStreak, 'week')}</strong><span className="muted small">Weekly streak</span><span className="muted small">Best: {plural(s.bestWeeklyStreak, 'week')}</span></div>
            </div>
          </div>

          <div className="field">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="label">This week</span>
              <span className="muted small">{s.week.done} of {s.week.goal}{s.week.met ? ' · reached 🌼' : ''}</span>
            </div>
            <div className="progress" role="progressbar" aria-label="This week" aria-valuemin={0} aria-valuemax={s.week.goal} aria-valuenow={s.week.done}>
              <div className="fill" style={{ width: `${Math.min(100, (s.week.done / s.week.goal) * 100)}%`, background: 'var(--brand)' }} />
            </div>
          </div>

          <div>
            <span className="label">Last 7 days</span>
            <div className="bar-chart goal-days" style={{ height: 90 }}>
              {s.days.map((d) => (
                <div
                  key={d.date}
                  className={`bar${d.met ? ' met' : ''}${d.rest ? ' rest' : ''}`}
                  style={{ height: `${Math.max(3, (d.count / maxDay) * 100)}%` }}
                  title={`${format(parseDate(d.date), 'EEE, MMM d')}: ${plural(d.count, 'task')}${d.rest ? ' (day off)' : ''}`}
                />
              ))}
            </div>
            <div className="bar-chart-labels">
              {s.days.map((d) => <span key={d.date}>{format(parseDate(d.date), 'EEEEE')}</span>)}
            </div>
          </div>
        </section>
      )}

      <section className="card stack" aria-labelledby="goal-settings">
        <div className="setting-row">
          <div>
            <h2 id="goal-settings" style={{ margin: 0 }}>Task goals</h2>
            <p className="muted small">Count completed tasks against a daily and a weekly goal.</p>
          </div>
          <Switch on={goals.enabled} onChange={(enabled) => save({ enabled })} label="Task goals" />
        </div>

        {goals.enabled && (
          <>
            <div className="setting-row">
              <div>
                <strong>Daily goal</strong>
                <p className="muted small">{plural(goals.daily, 'task')}</p>
              </div>
              <Stepper value={goals.daily} {...GOAL_LIMITS.daily} label="Daily goal" onChange={(daily) => save({ daily })} />
            </div>
            <div className="setting-row">
              <div>
                <strong>Weekly goal</strong>
                <p className="muted small">{plural(goals.weekly, 'task')}</p>
              </div>
              <Stepper value={goals.weekly} {...GOAL_LIMITS.weekly} label="Weekly goal" onChange={(weekly) => save({ weekly })} />
            </div>
            <div className="setting-row">
              <div>
                <strong>Goal celebrations</strong>
                <p className="muted small">Celebrate reaching your daily and weekly goals.</p>
              </div>
              <Switch on={goals.celebrate} onChange={(celebrate) => save({ celebrate })} label="Goal celebrations" />
            </div>

            <div className="stack" style={{ gap: 8 }}>
              <strong>Days off</strong>
              <div className="weekday-picker" role="group" aria-label="Days off">
                {order.map((d) => {
                  const on = goals.daysOff.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_NAMES[d]}
                      onClick={() => save({ daysOff: on ? goals.daysOff.filter((x) => x !== d) : [...goals.daysOff, d].sort() })}
                    >
                      {WEEKDAYS[d]}
                    </button>
                  );
                })}
              </div>
              <p className="muted small">Your daily streak is paused on days off.</p>
            </div>

            <div className="setting-row">
              <div>
                <strong>Vacation mode</strong>
                <p className="muted small">While it's on, streaks stay as they are even if you don't reach your goals.</p>
              </div>
              <Switch on={s.vacation} onChange={(on) => save({ vacations: setVacation(goals, on, today) })} label="Vacation mode" />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
