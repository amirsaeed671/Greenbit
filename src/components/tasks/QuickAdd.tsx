import { useEffect, useMemo, useRef, useState } from 'react';
import { parseQuickAdd, type Token } from '../../core/quickadd';
import { describeRecurrence } from '../../core/tasks';
import type { Label, Priority, Project, Reminder, WeekStart } from '../../core/types';
import { uid } from '../../db/repo';
import { taskRepo } from '../../db/taskRepo';
import { useUI } from '../../store/ui';
import { notificationPermission, requestNotifications } from '../../reminders/scheduler';
import { dueLabel } from './format';
import { Popover } from '../ui/Popover';
import { Select } from '../ui/Select';
import { SchedulePicker } from './SchedulePicker';
import { priorityOptions, projectOptions } from './TaskSheet';

export interface QuickAddDefaults {
  projectId?: string;
  dueDate?: string;
  labelId?: string;
}

interface Props {
  projects: Project[];
  labels: Label[];
  weekStartsOn: WeekStart;
  defaults?: QuickAddDefaults;
  onClose?: () => void;
  autoFocus?: boolean;
  /** Close after adding (the modal). Inline composers stay open for the next task, like Todoist. */
  closeOnAdd?: boolean;
}

/** Input with Todoist-style highlighting: the text is drawn by an overlay; the input above it is transparent. */
function HighlightInput({
  value,
  onChange,
  tokens,
  inputRef,
  onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  tokens: Token[];
  inputRef: React.RefObject<HTMLInputElement>;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  tokens.forEach((t, i) => {
    parts.push(value.slice(pos, t.start));
    parts.push(
      <mark key={i} className={`tok tok-${t.kind}`}>
        {value.slice(t.start, t.end)}
      </mark>,
    );
    pos = t.end;
  });
  parts.push(value.slice(pos));
  return (
    <div className="hl-wrap">
      <div className="hl-overlay" ref={overlay} aria-hidden="true">
        {parts}
        {'​'}
      </div>
      <input
        ref={inputRef}
        className="hl-input"
        value={value}
        placeholder="e.g. Pay rent every month on the 1st p1 #Home @bills 9am"
        aria-label="Task name. Type dates, times, p1–p4, #project, @label and ! reminders inline."
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(e) => overlay.current && (overlay.current.scrollLeft = e.currentTarget.scrollLeft)}
        autoComplete="off"
        spellCheck={false}
      />
    </div>
  );
}

export function QuickAdd({ projects, labels, weekStartsOn, defaults = {}, onClose, autoFocus = true, closeOnAdd = false }: Props) {
  const today = useUI((s) => s.today);
  const showToast = useUI((s) => s.showToast);
  const [text, setText] = useState('');
  const [description, setDescription] = useState('');
  const [manualDate, setManualDate] = useState(defaults.dueDate ?? '');
  const [manualTime, setManualTime] = useState('');
  const [manualPriority, setManualPriority] = useState<Priority>(4);
  const [manualProject, setManualProject] = useState<string>(defaults.projectId ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const dateChip = useRef<HTMLButtonElement>(null);
  const [schedOpen, setSchedOpen] = useState(false);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const parsed = useMemo(
    () =>
      parseQuickAdd(text, today, {
        projects: projects.map((p) => p.name),
        labels: labels.map((l) => l.name),
        weekStartsOn,
      }),
    [text, today, projects, labels, weekStartsOn],
  );
  const dueDate = parsed.dueDate ?? (manualDate || undefined);
  const dueTime = parsed.dueTime ?? (manualTime || undefined);
  const priority = parsed.priority ?? manualPriority;
  const projectName = parsed.project ?? projects.find((p) => p.id === manualProject)?.name;
  const labelNames = [...new Set([...(defaults.labelId ? [labels.find((l) => l.id === defaults.labelId)?.name ?? ''] : []), ...parsed.labels].filter(Boolean))];

  const [saving, setSaving] = useState(false);
  // A save can finish after this sheet was closed (and a new one opened); it must not close that one.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const submit = async () => {
    if (!parsed.title || saving) return;
    const snap = {
      text,
      rawDescription: description,
      parsed,
      description: description.trim(),
      dueDate,
      dueTime,
      priority,
      projectName,
      labelNames,
      manualProject,
    };
    setSaving(true);
    try {
      // Only report success once the task is really saved: the sheet stays open (text intact) until then.
      // If storage is stuck, the button keeps saying "Saving…" and the storage alert explains why;
      // the save finishes on its own once the storage is free, so retrying never makes duplicates.
      const task = await (async () => {
        const { projectId, labelIds } = await taskRepo.resolveNames(snap.projectName, snap.labelNames, projects, labels);
        const reminders: Reminder[] =
          snap.parsed.remindMinutesBefore !== undefined && snap.dueTime
            ? [
                {
                  id: uid(),
                  type: 'relative',
                  minutesBefore: snap.parsed.remindMinutesBefore,
                },
              ]
            : [];
        const task = await taskRepo.addTask({
          title: snap.parsed.title,
          description: snap.description || undefined,
          projectId: snap.parsed.project ? projectId : snap.manualProject || undefined,
          priority: snap.priority,
          labels: labelIds,
          dueDate: snap.dueDate,
          dueTime: snap.dueDate ? snap.dueTime : undefined,
          recurrence: snap.parsed.recurrence,
          reminders,
          createdAt: today,
        });
        return { task, reminders };
      })();
      if (!mounted.current) {
        /* already closed */
      } else if (closeOnAdd) onClose?.();
      else {
        // Keep anything typed while it was saving.
        setText((t) => (t === snap.text ? '' : t));
        setDescription((d) => (d === snap.rawDescription ? '' : d));
        inputRef.current?.focus();
      }
      if (task.reminders.length && notificationPermission() === 'default') void requestNotifications();
      const where = (snap.parsed.project ? snap.projectName : projects.find((p) => p.id === snap.manualProject)?.name) ?? 'Inbox';
      const note = snap.parsed.remindMinutesBefore !== undefined && !snap.dueTime ? ' (reminder skipped: add a time)' : '';
      showToast(`Task added to ${where}${note}`, {
        label: 'Undo',
        run: () => void taskRepo.deleteTask(task.task.id),
      });
    } catch (e) {
      showToast(`Couldn’t save “${snap.parsed.title}”: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const due = dueDate ? dueLabel(dueDate, today, dueTime) : null;
  // Typed dates win; the chip edits the manual ones and is locked while the text sets them.
  const typedSchedule = !!(parsed.dueDate || parsed.dueTime);

  return (
    <form
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <HighlightInput
        value={text}
        onChange={setText}
        tokens={parsed.tokens}
        inputRef={inputRef}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose?.();
        }}
      />
      <textarea className="qa-desc" placeholder="Description" rows={1} value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Description" />
      <div className="qa-chips">
        <button
          ref={dateChip}
          type="button"
          className={`chip${due ? ' set' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={schedOpen}
          disabled={typedSchedule}
          title={typedSchedule ? 'Set by the text you typed' : undefined}
          onClick={() => setSchedOpen((o) => !o)}
        >
          <svg className="prop-ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4" />
          </svg>
          <span>{due ? due.text : 'Date'}</span>
        </button>
        <Popover open={schedOpen} onClose={() => setSchedOpen(false)} anchor={dateChip} label="Due date" width={560}>
          <SchedulePicker
            value={{ dueDate: manualDate || undefined, dueTime: manualTime || undefined, reminders: [] }}
            onChange={(p) => {
              if ('dueDate' in p) setManualDate(p.dueDate ?? '');
              if ('dueTime' in p) setManualTime(p.dueTime ?? '');
            }}
            today={today}
            weekStartsOn={weekStartsOn}
            withRepeat={false}
            withReminders={false}
            onDone={() => {
              setSchedOpen(false);
              inputRef.current?.focus();
            }}
          />
        </Popover>
        <Select label="Priority" value={priority} options={priorityOptions} onChange={setManualPriority} triggerClass={`chip${priority < 4 ? ' set' : ''}`} disabled={!!parsed.priority}>
          <span className={`flag p${priority}`} aria-hidden="true">
            ⚑
          </span>
          <span>P{priority}</span>
        </Select>
        {parsed.recurrence && <span className="chip set">↻ {describeRecurrence(parsed.recurrence)}</span>}
        {parsed.remindMinutesBefore !== undefined && <span className="chip set">⏰ {parsed.remindMinutesBefore} min before</span>}
        {labelNames.map((l) => (
          <span key={l} className="chip set">
            @{l}
            {!labels.some((x) => x.name.toLowerCase() === l.toLowerCase()) && ' (new)'}
          </span>
        ))}
      </div>
      <div className="qa-foot">
        {parsed.project ? (
          <span className="chip set">
            #{parsed.project}
            {!projects.some((p) => p.name.toLowerCase() === parsed.project!.toLowerCase()) && parsed.project.toLowerCase() !== 'inbox' && ' (new)'}
          </span>
        ) : (
          <Select label="Project" value={manualProject} options={projectOptions(projects)} onChange={setManualProject} searchable={projects.length >= 6} />
        )}
        <span className="spacer" />
        {onClose && (
          <button type="button" className="btn small ghost" onClick={onClose}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn small primary" disabled={!parsed.title || saving}>
          {saving ? 'Saving…' : 'Add task'}
        </button>
      </div>
    </form>
  );
}
