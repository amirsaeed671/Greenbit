import { describe, expect, it } from 'vitest';
import { homePath, moduleOfPath, modulesOf, needsWelcome, toggleModule } from './modules';

describe('modules', () => {
  it('defaults to everything on and fills in missing ones', () => {
    expect(modulesOf(undefined)).toEqual({ tasks: true, notes: true, habits: true });
    expect(modulesOf({ modules: { habits: false } })).toEqual({ tasks: true, notes: true, habits: false });
  });

  it('never ends up with nothing on', () => {
    expect(modulesOf({ modules: { tasks: false, notes: false, habits: false } })).toEqual({ tasks: true, notes: true, habits: true });
    const onlyNotes = { tasks: false, notes: true, habits: false };
    expect(toggleModule(onlyNotes, 'notes', false)).toBe(onlyNotes);
    expect(toggleModule(onlyNotes, 'habits', true)).toEqual({ tasks: false, notes: true, habits: true });
  });

  it('opens on the first module that is on', () => {
    expect(homePath({ tasks: true, notes: true, habits: true })).toBe('/');
    expect(homePath({ tasks: false, notes: true, habits: true })).toBe('/notes');
    expect(homePath({ tasks: false, notes: false, habits: true })).toBe('/habits');
  });

  it('maps routes to their module, leaving shared screens alone', () => {
    expect(moduleOfPath('/')).toBe('tasks');
    expect(moduleOfPath('/upcoming')).toBe('tasks');
    expect(moduleOfPath('/goals')).toBe('tasks');
    expect(moduleOfPath('/labels/x')).toBe('tasks');
    expect(moduleOfPath('/notes/abc')).toBe('notes');
    expect(moduleOfPath('/habits/insights')).toBe('habits');
    expect(moduleOfPath('/notesy')).toBeNull();
    for (const p of ['/browse', '/settings', '/sync', '/projects/p1']) expect(moduleOfPath(p)).toBeNull();
  });

  it('welcomes only a brand-new person', () => {
    expect(needsWelcome({}, false)).toBe(true);
    expect(needsWelcome({}, true)).toBe(false);
    expect(needsWelcome({ modulesChosenAt: '2026-12-15T10:00:00Z' }, false)).toBe(false);
    expect(needsWelcome({ modules: { notes: false } }, false)).toBe(false);
  });
});
