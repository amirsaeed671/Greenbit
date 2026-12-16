import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Popover } from './Popover';

export interface Option<T extends string | number> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** A key that picks this option while the menu is open (e.g. "1" for Priority 1). */
  shortcut?: string;
}

interface Props<T extends string | number> {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  /** Accessible name, e.g. "Project". */
  label: string;
  /** Trigger content; defaults to the chosen option's icon and label. */
  children?: ReactNode;
  triggerClass?: string;
  /** Show a filter box (on by default from 8 options). */
  searchable?: boolean;
  /** Extra row at the bottom, e.g. "New project". Gets a close function. */
  footer?: (close: () => void) => ReactNode;
  disabled?: boolean;
  width?: number;
}

/**
 * A select drawn by the app rather than the browser: same look everywhere, type to filter,
 * ↑ ↓ to move, Enter to pick, Escape to close. Replaces native <select> in task forms.
 */
export function Select<T extends string | number>({ value, options, onChange, label, children, triggerClass = 'chip', searchable, footer, disabled, width = 260 }: Props<T>) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const search = searchable ?? options.length >= 8;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const current = options.find((o) => o.value === value);

  const show = () => {
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = () => setOpen(false);
  const pick = (o: Option<T>) => {
    onChange(o.value);
    close();
    anchor.current?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = shown.length;
      if (n) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    } else if (!search && !e.altKey && !e.metaKey && !e.ctrlKey) {
      const hit = options.find((o) => o.shortcut === e.key);
      if (hit) {
        e.preventDefault();
        pick(hit);
      }
    }
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? 'none'}`}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
      >
        {children ?? (
          <>
            {current?.icon}
            <span>{current?.label}</span>
          </>
        )}
      </button>
      <Popover open={open} onClose={close} anchor={anchor} label={label} width={width} className="menu-pop">
        <div className="menu" onKeyDown={onKeyDown}>
          {search ? (
            <input
              className="menu-search"
              placeholder="Type to filter"
              aria-label={`Filter ${label.toLowerCase()}`}
              aria-controls={id}
              aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
            />
          ) : null}
          <ul role="listbox" id={id} aria-label={label} tabIndex={search ? -1 : 0} aria-activedescendant={!search && shown[active] ? `${id}-${active}` : undefined}>
            {shown.map((o, i) => (
              <li
                key={String(o.value)}
                id={`${id}-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={`menu-opt${i === active ? ' active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
              >
                {o.icon}
                <span className="menu-opt-label">{o.label}</span>
                {o.shortcut && <kbd aria-hidden="true">{o.shortcut}</kbd>}
                {o.value === value && (
                  <svg className="menu-check" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                )}
              </li>
            ))}
            {!shown.length && <li className="menu-empty">No matches</li>}
          </ul>
          {footer && <div className="menu-foot">{footer(close)}</div>}
        </div>
      </Popover>
    </>
  );
}
