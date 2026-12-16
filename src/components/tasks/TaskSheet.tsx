import { useEffect, useRef, useState } from 'react';
import { describeRecurrence, PRIORITY_LABEL } from '../../core/tasks';
import { reminderPresetLabel } from '../../core/schedule';
import type { Label, Priority, Project, Task } from '../../core/types';
import { colorHex } from '../../data/colors';
import { taskRepo } from '../../db/taskRepo';
import { useSettings } from '../../db/hooks';
import { useUI } from '../../store/ui';
import { notificationPermission, requestNotifications } from '../../reminders/scheduler';
import { formatLong } from '../format';
import { Sheet } from '../Sheet';
import { Popover } from '../ui/Popover';
import { Select, type Option } from '../ui/Select';
import { dueLabel, formatTime, scheduleSummary } from './format';
import { SchedulePicker, type Schedule } from './SchedulePicker';

/* Small stroke icons for the property chips. */
const Ico = ({ d, fill }: { d: string; fill?: string }) => (
  <svg className="prop-ico" viewBox="0 0 24 24" aria-hidden="true" style={fill ? { fill, stroke: fill } : undefined}>
    <path d={d} />
  </svg>
);
const CAL = 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4';
const REPEAT = 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4';
const BELL = 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0';
const FLAG = 'M5 21V4h12l-2 4 2 4H5';
const TAG = 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01';

export const priorityOptions: Option<Priority>[] = ([1, 2, 3, 4] as Priority[]).map((p) => ({
  value: p,
  label: PRIORITY_LABEL[p],
  shortcut: String(p),
  icon: <Ico d={FLAG} fill={`var(--p${p})`} />,
}));

export function projectOptions(projects: Project[], current?: string): Option<string>[] {
  return [
    { value: '', label: 'Inbox', icon: <i className="dot inbox" aria-hidden="true" /> },
    ...projects
      .filter((p) => !p.archivedAt || p.id === current)
      .map((p) => ({ value: p.id, label: p.name, icon: <i className="dot" style={{ background: colorHex(p.color) }} aria-hidden="true" /> })),
  ];
}

function remindersChip(task: Task): string {
  if (!task.reminders.length) return 'Reminder';
  const r = task.reminders[0];
  const first = r.type === 'absolute' ? formatTime(r.at.slice(11)) : reminderPresetLabel(r.minutesBefore);
  return task.reminders.length > 1 ? `${first} +${task.reminders.length - 1}` : first;
}

export function TaskSheet({ task, projects, labels, onClose }: { task: Task | null; projects: Project[]; labels: Label[]; onClose: () => void }) {
  const today = useUI((s) => s.today);
  const showToast = useUI((s) => s.showToast);
  const weekStartsOn = useSettings().weekStartsOn;
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [sched, setSched] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const schedAnchor = useRef<HTMLElement | null>(null);
  const labelsAnchor = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setTitle(task?.title ?? '');
    setDesc(task?.description ?? '');
    setSched(false);
    setLabelsOpen(false);
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!task) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const set = (change: Partial<Task>) => void taskRepo.updateTask(task.id, change);
  const setSchedule = (patch: Partial<Schedule>) => {
    if (patch.reminders && patch.reminders.length > task.reminders.length) {
      if (notificationPermission() === 'default') void requestNotifications();
      else if (notificationPermission() === 'denied') showToast('Notifications are blocked in this browser; reminders will show inside Greenbit only');
    }
    set(patch);
  };
  const openSched = (e: React.MouseEvent<HTMLElement>) => {
    schedAnchor.current = e.currentTarget;
    setSched((o) => !o);
  };
  const due = task.dueDate ? dueLabel(task.dueDate, today, task.dueTime) : null;
  const project = projects.find((p) => p.id === task.projectId);
  const taskLabels = labels.filter((l) => task.labels.includes(l.id));

  return (
    <Sheet open title={task.completedAt ? 'Completed task' : 'Task'} onClose={onClose} wide>
      <div className="task-sheet">
        <div className="ts-head">
          <textarea
            className="ts-title"
            rows={1}
            value={title}
            aria-label="Task name"
            ref={(el) => {
              // Grow with the text so long titles wrap instead of scrolling sideways.
              if (el) {
                el.style.height = 'auto';
                el.style.height = `${el.scrollHeight + 2}px`;
              }
            }}
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            onBlur={() => title.trim() && title !== task.title && set({ title: title.trim() })}
          />
          <textarea
            className="ts-desc"
            value={desc}
            rows={2}
            placeholder="Add details (Markdown)"
            aria-label="Description"
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== (task.description ?? '') && set({ description: desc || undefined })}
          />
        </div>

        <div className="ts-props" role="group" aria-label="Task details">
          <button type="button" className={`prop${due ? ' set' : ' unset'}`} aria-haspopup="dialog" aria-expanded={sched} onClick={openSched}>
            <span className="prop-k">Date</span>
            <Ico d={CAL} />
            <span className={`prop-v${due ? ` due ${due.tone}` : ''}`}>{due ? due.text : 'Date'}</span>
          </button>
          <button type="button" className={`prop${task.recurrence ? ' set' : ' unset'}`} aria-haspopup="dialog" onClick={openSched}>
            <span className="prop-k">Repeat</span>
            <Ico d={REPEAT} />
            <span className="prop-v">{task.recurrence ? describeRecurrence(task.recurrence) : 'Repeat'}</span>
          </button>
          <button type="button" className={`prop${task.reminders.length ? ' set' : ' unset'}`} aria-haspopup="dialog" onClick={openSched}>
            <span className="prop-k">Reminder</span>
            <Ico d={BELL} />
            <span className="prop-v">{remindersChip(task)}</span>
          </button>
          <Select label="Priority" value={task.priority} options={priorityOptions} onChange={(p) => set({ priority: p })} triggerClass={`prop${task.priority < 4 ? ` set prio-${task.priority}` : ' unset'}`}>
            <span className="prop-k">Priority</span>
            <Ico d={FLAG} fill={task.priority < 4 ? `var(--p${task.priority})` : undefined} />
            <span className="prop-v">{PRIORITY_LABEL[task.priority]}</span>
          </Select>
          <Select label="Project" value={task.projectId ?? ''} options={projectOptions(projects, task.projectId)} onChange={(id) => set({ projectId: id || undefined })} triggerClass="prop set" searchable={projects.length >= 6}>
            <span className="prop-k">Project</span>
            <i className={`dot${project ? '' : ' inbox'}`} style={project ? { background: colorHex(project.color) } : undefined} aria-hidden="true" />
            <span className="prop-v">{project?.name ?? 'Inbox'}</span>
          </Select>
          <button ref={labelsAnchor} type="button" className={`prop${taskLabels.length ? ' set' : ' unset'}`} aria-haspopup="dialog" aria-expanded={labelsOpen} onClick={() => setLabelsOpen((o) => !o)}>
            <span className="prop-k">Labels</span>
            <Ico d={TAG} />
            <span className="prop-v">{taskLabels.length ? taskLabels.map((l) => `@${l.name}`).join(' ') : 'Labels'}</span>
          </button>
        </div>

        <p className="ts-summary">
          {scheduleSummary(task)}
          {task.recurrence && task.completions?.length ? ` Done ${task.completions.length}×, last ${formatLong(task.completions[task.completions.length - 1])}.` : ''}
        </p>

        <div className="ts-actions row">
          {task.completedAt ? (
            <button className="btn" onClick={() => void taskRepo.reopen(task.id)}>
              Reopen
            </button>
          ) : null}
          <span className="spacer" />
          <button
            className="btn danger"
            onClick={() => {
              void taskRepo.deleteTask(task.id);
              onClose();
              showToast('Task deleted', { label: 'Undo', run: () => void taskRepo.restoreTask(task) });
            }}
          >
            Delete task
          </button>
        </div>
      </div>

      <Popover open={sched} onClose={() => setSched(false)} anchor={schedAnchor as React.RefObject<HTMLElement>} label="Schedule" width={580} initialFocus=".sched-type input">
        <SchedulePicker value={task} onChange={setSchedule} today={today} weekStartsOn={weekStartsOn} onDone={() => (setSched(false), schedAnchor.current?.focus())} />
      </Popover>
      <Popover open={labelsOpen} onClose={() => setLabelsOpen(false)} anchor={labelsAnchor} label="Labels" width={280}>
        <LabelPicker
          labels={labels}
          chosen={task.labels}
          onToggle={(id) => set({ labels: task.labels.includes(id) ? task.labels.filter((x) => x !== id) : [...task.labels, id] })}
          onCreate={async (name) => {
            const id = (await taskRepo.addLabel(name)).id;
            set({ labels: [...task.labels, id] });
          }}
        />
      </Popover>
    </Sheet>
  );
}

/** Tick labels on and off; typing a name that doesn't exist offers to create it. */
function LabelPicker({ labels, chosen, onToggle, onCreate }: { labels: Label[]; chosen: string[]; onToggle: (id: string) => void; onCreate: (name: string) => Promise<void> }) {
  const [q, setQ] = useState('');
  const name = q.trim().replace(/^@/, '');
  const shown = labels.filter((l) => l.name.toLowerCase().includes(name.toLowerCase()));
  const exact = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
  return (
    <div className="menu">
      <input
        className="menu-search"
        placeholder="Find or create a label"
        aria-label="Find or create a label"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !name) return;
          e.preventDefault();
          if (exact) onToggle(exact.id);
          else void onCreate(name);
          setQ('');
        }}
      />
      <ul role="group" aria-label="Labels">
        {shown.map((l) => {
          const on = chosen.includes(l.id);
          return (
            <li key={l.id}>
              <button type="button" role="menuitemcheckbox" aria-checked={on} className="menu-opt" onClick={() => onToggle(l.id)}>
                <i className="dot" style={{ background: colorHex(l.color) }} aria-hidden="true" />
                <span className="menu-opt-label">@{l.name}</span>
                {on && (
                  <svg className="menu-check" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                )}
              </button>
            </li>
          );
        })}
        {!shown.length && !name && <li className="menu-empty">No labels yet. Type a name to create one.</li>}
      </ul>
      {name && !exact && (
        <div className="menu-foot">
          <button
            type="button"
            className="menu-opt create"
            onClick={() => {
              void onCreate(name);
              setQ('');
            }}
          >
            ＋ Create “@{name}”
          </button>
        </div>
      )}
    </div>
  );
}
