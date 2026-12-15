import { MODULE_IDS, toggleModule, type ModuleId, type Modules } from '../core/modules';
import { IconGarden, IconNotes, IconToday } from './Icons';
import { Switch } from './Switch';

export const MODULE_INFO: Record<ModuleId, { name: string; blurb: string; Icon: typeof IconToday }> = {
  tasks: { name: 'Tasks', blurb: 'To-dos with due dates, projects, reminders and daily goals.', Icon: IconToday },
  notes: { name: 'Notes', blurb: 'Markdown notes with checklists and tables.', Icon: IconNotes },
  habits: { name: 'Habits', blurb: 'Habits that grow into plants as you keep them up.', Icon: IconGarden },
};

/** A switch per module; the last one on can't be turned off. */
export function ModulePicker({ value, onChange }: { value: Modules; onChange: (m: Modules) => void }) {
  const onCount = MODULE_IDS.filter((k) => value[k]).length;
  return (
    <div className="module-picker">
      {MODULE_IDS.map((id) => {
        const { name, blurb, Icon } = MODULE_INFO[id];
        const last = value[id] && onCount === 1;
        return (
          <div key={id} className={`setting-row module-row${value[id] ? ' on' : ''}`}>
            <Icon width={24} height={24} aria-hidden="true" className="module-icon" />
            <div className="module-text">
              <strong>{name}</strong>
              <p className="muted small">{last ? 'Keep at least one part of the app on.' : blurb}</p>
            </div>
            <Switch on={value[id]} disabled={last} onChange={(on) => onChange(toggleModule(value, id, on))} label={name} />
          </div>
        );
      })}
    </div>
  );
}
