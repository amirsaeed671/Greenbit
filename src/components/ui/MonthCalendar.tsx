import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import { addMonths, parseDate } from '../../core/dates';
import { monthGrid, weekdayLetters } from '../../core/schedule';
import type { WeekStart } from '../../core/types';
import { IconLeft, IconRight } from '../Icons';

interface Props {
  value?: string;
  onPick: (date: string) => void;
  today: string;
  weekStartsOn: WeekStart;
  /** Dates to tint, e.g. where a repeating task falls. */
  marked?: Set<string>;
  min?: string;
  max?: string;
}

/** A month of day buttons with previous/next month; used by the Schedule picker and the log sheet's date chip. */
export function MonthCalendar({ value, onPick, today, weekStartsOn, marked, min, max }: Props) {
  const [month, setMonth] = useState((value ?? today).slice(0, 7));
  useEffect(() => {
    if (value) setMonth(value.slice(0, 7));
  }, [value]);
  const first = `${month}-01`;
  const canPrev = !min || addMonths(first, -1).slice(0, 7) >= min.slice(0, 7);
  const canNext = !max || addMonths(first, 1).slice(0, 7) <= max.slice(0, 7);
  return (
    <div className="mcal">
      <div className="mcal-head">
        <strong aria-live="polite">{format(parseDate(first), 'MMMM yyyy')}</strong>
        <span className="row">
          <button type="button" className="mcal-nav" aria-label="Previous month" disabled={!canPrev} onClick={() => setMonth(addMonths(first, -1).slice(0, 7))}>
            <IconLeft width={18} height={18} />
          </button>
          <button type="button" className="mcal-nav" aria-label="Next month" disabled={!canNext} onClick={() => setMonth(addMonths(first, 1).slice(0, 7))}>
            <IconRight width={18} height={18} />
          </button>
        </span>
      </div>
      <table className="mcal-grid" role="grid">
        <thead>
          <tr>
            {weekdayLetters(weekStartsOn).map((d) => (
              <th key={d.full} scope="col" abbr={d.full}>
                {d.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(month, weekStartsOn).map((week, i) => (
            <tr key={i}>
              {week.map((d, j) => (
                <td key={j}>
                  {d && (
                    <button
                      type="button"
                      className={`mcal-day${d === value ? ' sel' : ''}${d === today ? ' today' : ''}${marked?.has(d) && d !== value ? ' marked' : ''}${d < today ? ' past' : ''}`}
                      aria-label={format(parseDate(d), 'EEEE, MMMM d')}
                      aria-pressed={d === value}
                      aria-current={d === today ? 'date' : undefined}
                      disabled={(!!min && d < min) || (!!max && d > max)}
                      onClick={() => onPick(d)}
                    >
                      {Number(d.slice(8))}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
