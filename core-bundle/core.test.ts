// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Entry, Habit, Label, Note, Project, Task } from '../src/core/types';
import { summarize } from '../src/core/analytics';
import { addDays } from '../src/core/dates';
import { call, completeTask, goalsModel, habitsModel, modules, insightsModel, mostUsedAmount, notesModel, plainText, quickAdd, quickNote, reminderTimes, reopenTask, tasksModel, type CoreState } from './index';

const TODAY = '2026-12-09'; // a Wednesday
let seq = 0;
const task = (over: Partial<Task> = {}): Task => ({ id: `t${++seq}`, title: `Task ${seq}`, priority: 4, labels: [], reminders: [], order: seq, createdAt: '2026-12-01', hlc: '1', ...over });
const project = (id: string, name: string, over: Partial<Project> = {}): Project => ({ id, name, color: 'blue', order: 0, hlc: '1', ...over });
const state = (tables: CoreState['tables'], settings?: object): CoreState => ({ tables, settings: settings ? { value: settings } : undefined });
const titles = (m: ReturnType<typeof tasksModel>) => m.sections.map((s) => [s.title, s.rows.map((r) => r.title)]);

describe('tasks model', () => {
  const tasks = [
    task({ title: 'late', dueDate: '2026-12-07' }),
    task({ title: 'today p1', dueDate: TODAY, priority: 1 }),
    task({ title: 'today 9am', dueDate: TODAY, dueTime: '09:00' }),
    task({ title: 'today 6pm', dueDate: TODAY, dueTime: '18:00', projectId: 'home' }),
    task({ title: 'tomorrow', dueDate: '2026-12-10', projectId: 'home' }),
    task({ title: 'in a month', dueDate: '2027-01-15' }),
    task({ title: 'someday' }),
    task({ title: 'done', dueDate: TODAY, completedAt: '2026-12-09T08:00:00Z' }),
    task({ title: 'deleted', dueDate: TODAY, deletedAt: '2026-12-09T08:00:00Z' }),
    task({ title: 'archived project', projectId: 'old' }),
  ];
  const s = state({ tasks, projects: [project('home', 'Home'), project('old', 'Old', { archivedAt: '2026-11-01' })] });

  it('Today: overdue on top, then today in the app’s order (timed first, then priority)', () => {
    const m = tasksModel(s, { kind: 'today' }, TODAY, '12:00');
    expect(titles(m)).toEqual([
      ['Overdue', ['late']],
      ['Today', ['today 9am', 'today 6pm', 'today p1']],
    ]);
    expect(m.count).toBe(4);
    const nine = m.sections[1].rows[0];
    expect(nine.due).toBe('9:00 AM');
    expect(nine.overdue).toBe(true); // 9am has passed at noon
    expect(m.sections[1].rows[1]).toMatchObject({ projectName: 'Home', projectColor: '#3b7ddd', overdue: false });
    expect(m.sections[0].rows[0]).toMatchObject({ due: 'Dec 7', dueTone: 'overdue' });
  });

  it('rows carry label names and whether there is a description', () => {
    const labels: Label[] = [
      { id: 'l1', name: 'errands', color: 'red', hlc: '1' },
      { id: 'l2', name: 'gone', color: 'red', hlc: '1', deletedAt: '2026-12-01T00:00:00Z' },
    ];
    const t = [
      task({ title: 'with', dueDate: TODAY, labels: ['l1', 'l2', 'missing'], description: 'Bring the list' }),
      task({ title: 'without', dueDate: TODAY, description: '  ' }),
    ];
    const rows = tasksModel(state({ tasks: t, labels }), { kind: 'today' }, TODAY).sections.flatMap((x) => x.rows);
    expect(rows.map((r) => [r.title, r.labels, r.hasDescription])).toEqual([
      ['with', ['errands'], true],
      ['without', [], false],
    ]);
  });

  it('Upcoming: same range and order as the Upcoming page, empty days dropped', () => {
    const m = tasksModel(s, { kind: 'upcoming' }, TODAY);
    expect(titles(m)).toEqual([
      ['Overdue', ['late']],
      ['Dec 9 · Today', ['today 9am', 'today 6pm', 'today p1']],
      ['Dec 10 · Tomorrow', ['tomorrow']],
      ['Later', ['in a month']],
      ['No date', ['someday', 'archived project']],
    ]);
    expect(m.sections[2].date).toBe('2026-12-10');
  });

  it('Overdue, Inbox, a project and a picked date', () => {
    expect(titles(tasksModel(s, { kind: 'overdue' }, TODAY, '10:00'))).toEqual([['Overdue', ['late', 'today 9am']]]);
    // Tasks in an archived project count as Inbox for the widget, as they have nowhere else to show.
    expect(titles(tasksModel(s, { kind: 'inbox' }, TODAY))).toEqual([['Inbox', ['late', 'today 9am', 'today p1', 'in a month', 'someday', 'archived project']]]);
    expect(titles(tasksModel(s, { kind: 'project', id: 'home' }, TODAY))).toEqual([['Home', ['today 6pm', 'tomorrow']]]);
    const gone = tasksModel(s, { kind: 'project', id: 'old' }, TODAY);
    expect(gone.title).toBe('Project not found');
    expect(gone.count).toBe(0);
    const d = tasksModel(s, { kind: 'date', date: '2026-12-10' }, TODAY);
    expect(d.title).toBe('Tomorrow');
    expect(titles(d)).toEqual([['Tomorrow', ['tomorrow']]]);
    // An empty picked date still has its section, so the widget can offer "add here".
    expect(tasksModel(s, { kind: 'date', date: '2026-12-25' }, TODAY).sections).toHaveLength(1);
  });

  it('Completed: last 7 days, newest first, recurring tasks through their completions', () => {
    const c = state({
      tasks: [
        task({ title: 'yesterday', completedAt: '2026-12-08T10:00:00Z' }),
        task({ title: 'eight days ago', completedAt: '2026-12-01T10:00:00Z' }),
        task({ title: 'daily run', dueDate: '2026-12-10', recurrence: { freq: 'daily', interval: 1 }, completions: ['2026-12-02', '2026-12-09'] }),
        task({ title: 'old series', dueDate: '2026-12-20', recurrence: { freq: 'weekly', interval: 1 }, completions: ['2026-11-20'] }),
        task({ title: 'open' }),
      ],
    });
    const m = tasksModel(c, { kind: 'completed' }, TODAY);
    expect(titles(m)).toEqual([['Last 7 days', ['daily run', 'yesterday']]]);
    expect(m.sections[0].rows[0]).toMatchObject({ completed: true, canReopen: false, completedOn: '2026-12-09', recurrence: 'Every day' });
    expect(m.sections[0].rows[1]).toMatchObject({ completed: true, canReopen: true, completedOn: '2026-12-08' });
  });

  it('completing moves a recurring task on; reopening clears completedAt', () => {
    const r = completeTask(task({ dueDate: TODAY, recurrence: { freq: 'weekly', interval: 1 } }), TODAY, '2026-12-09T09:00:00Z');
    expect(r.dueDate).toBe('2026-12-16');
    expect(r.completions).toEqual([TODAY]);
    expect(r.completedAt).toBeUndefined();
    const done = completeTask(task(), TODAY, '2026-12-09T09:00:00Z');
    expect(done.completedAt).toBe('2026-12-09T09:00:00Z');
    expect('completedAt' in reopenTask(done)).toBe(false);
  });
});

describe('quick add', () => {
  const s = state({ projects: [project('home', 'Home')] });
  it('uses Greenbit’s parser: date, time, recurrence, priority, known project', () => {
    const r = quickAdd('Pay rent every month on the 1st p1 #Home 9am', TODAY, s);
    expect(r.title).toBe('Pay rent');
    expect(r.priority).toBe(1);
    expect(r.projectId).toBe('home');
    expect(r.dueDate).toBe('2027-01-01');
    expect(r.dueTime).toBe('09:00');
    expect(r.recurrence).toBe('Every month on the 1st');
    expect(r.tokens.map((t) => t.kind).sort()).toEqual(['priority', 'project', 'recurrence', 'time']);
    expect(r.task).toMatchObject({ title: 'Pay rent', projectId: 'home', priority: 1, labels: [], reminders: [], createdAt: TODAY });
  });
  it('a new #project is created on save; chips fill what the text doesn’t say', () => {
    const r = quickAdd('Buy paint #Garage', TODAY, s, { dueDate: '2026-12-10', priority: 2, projectId: 'home' });
    expect(r.newProject).toEqual({ name: 'Garage', color: 'berry' }); // same pick as taskRepo.resolveNames
    expect(r.projectId).toBeUndefined();
    expect(r.projectName).toBe('Garage');
    expect(r.dueDate).toBe('2026-12-10');
    expect(r.due).toBe('Tomorrow');
    expect(r.priority).toBe(2);
    expect(quickAdd('Buy paint', TODAY, s, { projectId: 'home' }).projectName).toBe('Home');
    expect(quickAdd('Buy paint', TODAY, s, { projectId: 'gone' }).projectName).toBe('Inbox');
  });
  it('@labels and !reminders stay in the title and are flagged', () => {
    const r = quickAdd('Call mum @family tomorrow !30m', TODAY, s);
    expect(r.unsupported.sort()).toEqual(['label', 'reminder']);
    expect(r.title).toBe('Call mum @family !30m');
    expect(r.dueDate).toBe('2026-12-10');
    expect(r.task!.labels).toEqual([]);
    expect(r.task!.reminders).toEqual([]);
    expect(quickAdd('   ', TODAY, s).task).toBeNull();
  });
});

describe('habits model', () => {
  const h = (over: Partial<Habit>): Habit => ({ id: 'h', name: 'Read', unit: 'pages', frequency: 'daily', minimum: 5, target: 10, stretch: 20, plant: 'tulip', createdAt: '2026-11-01', ...over });
  const e = (habitId: string, date: string, volume: number, i = 0): Entry => ({ id: `${habitId}-${date}-${i}`, habitId, date, volume, updatedAt: `${date}T0${i}:00:00Z` });

  it('progress in the current period for daily, weekly and monthly habits, honouring week start', () => {
    const habits = [h({ id: 'd' }), h({ id: 'w', frequency: 'weekly', minimum: 2, target: 3, stretch: 5 }), h({ id: 'm', frequency: 'monthly', minimum: 10, target: 20, stretch: 30 }), h({ id: 'a', archivedAt: '2026-12-01' })];
    // Sunday Dec 6 is in this week only when weeks start on Sunday.
    const entries = [e('d', TODAY, 12), e('w', '2026-12-06', 1), e('w', '2026-12-08', 1), e('m', '2026-12-01', 15), e('m', '2026-11-30', 99)];
    const mon = habitsModel(state({ habits, entries }), TODAY, 1);
    expect(mon.map((r) => [r.id, r.volume, r.tier, r.period])).toEqual([
      ['d', 12, 'target', 'today'],
      ['w', 1, 'below', 'this week'],
      ['m', 15, 'minimum', 'this month'],
    ]);
    const sun = habitsModel(state({ habits, entries }, { weekStartsOn: 0 }), TODAY);
    expect(sun.find((r) => r.id === 'w')!.volume).toBe(2);
    expect(mon[0].plant).toMatchObject({ species: 'tulip', leaf: '#3F9A62' });
  });

  it('streak and plant stage come from the app’s own rules', () => {
    const days = ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', TODAY];
    const r = habitsModel(state({ habits: [h({ id: 'd' })], entries: days.map((d) => e('d', d, 10)) }), TODAY, 1)[0];
    expect(r.streak).toBe(7);
    expect(r.plant.stage).toBe('bloom');
  });

  it('most-used amount: the commonest of the last 20 entries, most recent on a tie, 1 when none', () => {
    const list = [e('x', '2026-12-01', 5), e('x', '2026-12-02', 5), e('x', '2026-12-03', 10), e('x', '2026-12-04', 10), e('y', '2026-12-04', 7)];
    expect(mostUsedAmount(list, 'x')).toBe(10);
    expect(mostUsedAmount([...list, e('x', '2026-11-01', 5)], 'x')).toBe(5);
    expect(mostUsedAmount(list, 'none')).toBe(1);
    const many = [...Array.from({ length: 20 }, (_, i) => e('z', `2026-12-${String(i + 1).padStart(2, '0')}`, 3)), ...Array.from({ length: 30 }, (_, i) => e('z', `2026-10-${String(i + 1).padStart(2, '0')}`, 8))];
    expect(mostUsedAmount(many, 'z')).toBe(3);
  });
});

describe('insights model', () => {
  const h = (over: Partial<Habit>): Habit => ({ id: 'h', name: 'Read', unit: 'pages', frequency: 'daily', minimum: 5, target: 10, stretch: 20, plant: 'tulip', createdAt: '2026-10-01', ...over });
  const e = (habitId: string, date: string, volume: number): Entry => ({ id: `${habitId}-${date}`, habitId, date, volume });
  // Read: every day for the last 10 days; Walk: every other day over the last 30; Old: archived.
  const habits = [h({ id: 'r' }), h({ id: 'w', name: 'Walk', unit: 'km', minimum: 1, target: 3, stretch: 5 }), h({ id: 'o', name: 'Old', archivedAt: '2026-11-01' })];
  const entries = [
    ...Array.from({ length: 10 }, (_, i) => e('r', addDays(TODAY, -i), 12)),
    ...Array.from({ length: 15 }, (_, i) => e('w', addDays(TODAY, -2 * i), 3)),
  ];
  const tasks = [
    task({ title: 'done this week', completedAt: '2026-12-07T10:00:00Z' }),
    task({ title: 'done long ago', completedAt: '2026-11-01T10:00:00Z' }),
    task({ title: 'daily, 3 times this week', recurrence: { freq: 'daily', interval: 1 }, completions: ['2026-12-01', '2026-12-05', '2026-12-08', TODAY] }),
    task({ title: 'deleted', completedAt: TODAY + 'T09:00:00Z', deletedAt: TODAY + 'T10:00:00Z' }),
  ];
  const m = insightsModel(state({ habits, entries, tasks }), TODAY, 30, 28, 1);

  it('matches the Insights page’s own figures for the last 30 days', () => {
    const live = habits.slice(0, 2);
    const s = summarize(live, entries, TODAY, 1, addDays(TODAY, -29));
    expect(m).toMatchObject({ days: 30, habits: 2, rate: s.rate, met: s.met, decided: s.decided, activeDays: s.activeDays, totalDays: s.totalDays, sunlight: s.sunlight });
    expect(m.best).toEqual({ name: 'Read', streak: 10, frequency: 'daily' });
    // Nothing logged in the 30 days before, so the rate went up by the whole rate.
    expect(m.rateChange).toBe(Math.round(s.rate! * 100));
  });

  it('counts tasks checked off in the last 7 days, each completion of a recurring task', () => {
    expect(m.tasksDone).toBe(4);
  });

  it('heatmap: 28 days oldest first, share of habits tended', () => {
    expect(m.heat).toHaveLength(28);
    expect(m.heat.at(-1)).toEqual({ date: TODAY, level: 4 }); // both tended today
    expect(m.heat.at(-2)).toEqual({ date: addDays(TODAY, -1), level: 2 }); // only Read
    expect(m.heat[0]).toEqual({ date: addDays(TODAY, -27), level: 0 }); // nothing (Walk is every other day)
    expect(m.heat[1]).toEqual({ date: addDays(TODAY, -26), level: 2 }); // only Walk
  });

  it('no habits: empty figures, no heatmap levels', () => {
    const none = insightsModel(state({ tasks }), TODAY);
    expect(none).toMatchObject({ habits: 0, rate: null, best: null, sunlight: 0, tasksDone: 4 });
    expect(none.heat.every((d) => d.level === null)).toBe(true);
  });
});

describe('notes model', () => {
  const n = (id: string, over: Partial<Note>): Note => ({ id, title: id, body: '', pinned: false, labels: [], createdAt: '2026-12-01T00:00:00Z', ...over });
  it('pinned first, then most recently updated; deleted notes left out', () => {
    const m = notesModel(state({ notes: [n('old', { updatedAt: '2026-12-01T00:00:00Z' }), n('new', { updatedAt: '2026-12-08T00:00:00Z' }), n('pin', { pinned: true, updatedAt: '2026-11-01T00:00:00Z' }), n('gone', { deletedAt: 'x' }), n('', { title: '  ' })] }));
    expect(m.map((x) => x.title)).toEqual(['pin', 'new', 'old', 'Untitled']);
  });
  it('previews are plain text', () => {
    const md = '# Plan\n\n- [ ] **Buy** _milk_\n- [x] ~~eggs~~\n1. call [Sam](https://x.y)\n\n> quote `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```';
    expect(plainText(md)).toBe('Plan\nBuy milk\neggs\ncall Sam\nquote code\n a b\n 1 2\nlet x = 1;');
  });
  it('quick notes are Markdown, with line breaks kept between plain lines', () => {
    const q = quickNote(' Groceries ', '# Plan\r\nmilk\neggs\n- bread\n- jam\n\n> later\n```\na\nb\n```', '2026-12-09T10:00:00Z');
    expect(q.title).toBe('Groceries');
    expect(q.body).toBe('# Plan\nmilk  \neggs\n- bread\n- jam\n\n> later\n```\na\nb\n```');
    expect(plainText(q.body)).toBe('Plan\nmilk\neggs\nbread\njam\nlater\na\nb');
  });
  it('previews drop Markdown escapes', () => {
    expect(plainText('\\# gellix d  \n\\- fjdnd')).toBe('# gellix d\n- fjdnd');
  });
});

describe('reminders', () => {
  it('lists upcoming fire times as local times, open tasks only', () => {
    const tasks = [
      task({ id: 'a', title: 'A', dueDate: TODAY, dueTime: '10:00', reminders: [{ id: 'r1', type: 'relative', minutesBefore: 30 }] }),
      task({ id: 'b', title: 'B', reminders: [{ id: 'r2', type: 'absolute', at: '2026-12-09T08:00' }] }),
      task({ id: 'c', title: 'C', completedAt: 'x', reminders: [{ id: 'r3', type: 'absolute', at: '2026-12-10T08:00' }] }),
      task({ id: 'd', title: 'D', reminders: [{ id: 'r4', type: 'relative', minutesBefore: 5 }] }),
    ];
    expect(reminderTimes(state({ tasks }), '2026-12-09T09:00')).toEqual([{ key: 'a|r1|2026-12-09T09:30', taskId: 'a', title: 'A', atLocal: '2026-12-09T09:30' }]);
  });
});

describe('core.js bundle', () => {
  let core: { call(name: string, args: string): string };
  beforeAll(() => {
    const out = join(mkdtempSync(join(tmpdir(), 'core-')), 'core.js');
    execFileSync(process.execPath, ['core-bundle/build.mjs', '--out', out]);
    // A bare context: only the language built-ins, like JavaScriptSandbox or QuickJS.
    const ctx = vm.createContext({});
    vm.runInContext(readFileSync(out, 'utf8'), ctx);
    core = vm.runInContext('GreenbitCore', ctx);
  });

  it('runs in a bare JS engine and gives the same answers as the sources', () => {
    const s = state({ tasks: [task({ title: 'x', dueDate: TODAY }), task({ title: 'y', dueDate: '2026-12-01' })] });
    const viaBundle = JSON.parse(core.call('tasksModel', JSON.stringify([s, { kind: 'today' }, TODAY, '12:00'])));
    expect(viaBundle.ok).toEqual(JSON.parse(JSON.stringify(tasksModel(s, { kind: 'today' }, TODAY, '12:00'))));
    expect(JSON.parse(core.call('version', '[]'))).toEqual({ ok: 1 });
    expect(JSON.parse(core.call('quickAdd', JSON.stringify(['Tea tomorrow 5pm', TODAY, state({})]))).ok.dueTime).toBe('17:00');
  });

  it('reports errors as JSON instead of throwing', () => {
    expect(JSON.parse(core.call('nope', '[]'))).toEqual({ error: 'Unknown function: nope' });
    expect(JSON.parse(core.call('tasksModel', '[null]')).error).toBeTruthy();
    expect(JSON.parse(call('nope', '[]')).error).toBe('Unknown function: nope');
  });
});

describe('goals model', () => {
  const done = (day: string, n: number) => Array.from({ length: n }, () => task({ completedAt: `${day}T10:00:00Z`, completions: [day] }));
  const tasks = [...done(TODAY, 3), ...done('2026-12-08', 2), ...done('2026-12-07', 2), task({ title: 'open' })];

  it('counts today and this week against the saved goals', () => {
    const m = goalsModel(state({ tasks }, { weekStartsOn: 1, taskGoals: { daily: 2, weekly: 10 } }), TODAY);
    expect(m.today).toMatchObject({ done: 3, goal: 2, met: true });
    expect(m.week).toMatchObject({ done: 7, goal: 10, met: false, start: '2026-12-07' });
    expect(m.dailyStreak).toBe(3);
    expect(m.days.map((d) => d.count)).toEqual([0, 0, 0, 0, 2, 2, 3]);
  });

  it('uses the default goals when none are saved', () => {
    const m = goalsModel(state({ tasks }), TODAY);
    expect(m.goals.daily).toBe(5);
    expect(m.today.met).toBe(false);
  });
});

describe('modules', () => {
  it('reports which parts of the app are on, all of them by default', () => {
    expect(modules(state({}))).toEqual({ tasks: true, notes: true, habits: true });
    expect(modules(state({}, { modules: { notes: false } }))).toEqual({ tasks: true, notes: false, habits: true });
  });
});
