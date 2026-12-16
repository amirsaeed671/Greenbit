import { useEffect, useId, useState } from 'react';
import { parseTimeInput, timeSuggestions } from '../../core/schedule';
import { formatTime } from '../tasks/format';

interface Props {
  value?: string; // "HH:mm"
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
}

/**
 * One text box for a time, instead of hour, minute and AM/PM selects: type "930", "9:30pm" or "21:30".
 * While typing it suggests what the text could mean (9:30 AM / 9:30 PM); Enter or a tap picks one.
 */
export function TimeInput({ value, onChange, label, placeholder = 'e.g. 9:30 pm', autoFocus }: Props) {
  const [text, setText] = useState(value ? formatTime(value) : '');
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const id = useId();
  useEffect(() => {
    if (!focused) setText(value ? formatTime(value) : '');
  }, [value, focused]);
  const typed = text.trim() !== '' && text !== (value ? formatTime(value) : '');
  const list = typed ? timeSuggestions(text) : [];
  const invalid = typed && !parseTimeInput(text);

  const pick = (t: string) => {
    onChange(t);
    setText(formatTime(t));
    setActive(0);
  };

  return (
    <div className="time-input">
      <input
        aria-label={label}
        role="combobox"
        aria-expanded={list.length > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={list.length ? `${id}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        inputMode="text"
        autoComplete="off"
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          if (list.length) pick(list[Math.min(active, list.length - 1)]);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (list.length) setActive((i) => (i + 1) % list.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (list.length) pick(list[Math.min(active, list.length - 1)]);
          }
        }}
      />
      {list.length > 0 && (
        <ul className="menu time-sugg" role="listbox" id={id} aria-label={`${label} suggestions`}>
          {list.map((t, i) => (
            <li
              key={t}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`menu-opt${i === active ? ' active' : ''}`}
              // mousedown, not click: it runs before the input's blur
              onMouseDown={(e) => {
                e.preventDefault();
                pick(t);
              }}
            >
              {formatTime(t)}
            </li>
          ))}
        </ul>
      )}
      {invalid && <span className="help">Try 9:30, 930 or 9:30 pm</span>}
    </div>
  );
}
