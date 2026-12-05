/**
 * Phone screenshots for the F-Droid listing (fastlane/metadata/android/en-US/images/phoneScreenshots).
 *
 *   npx vite --port 5199 &           # the dev server
 *   node scripts/store-screenshots.mjs [http://localhost:5199]
 *
 * Seeds sample tasks, notes and habits through the app's own repositories (in a fresh browser
 * profile, so nothing of yours is touched) and captures the same screens on a 360×780 phone.
 * Widgets can't be captured here: add those from a real phone.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

// Playwright isn't a project dependency; use the one installed on the machine.
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] ?? 'http://localhost:5199';
const out = 'fastlane/metadata/android/en-US/images/phoneScreenshots';
mkdirSync(out, { recursive: true });

async function seed(page) {
  await page.evaluate(async () => {
    const { repo } = await import('/src/db/repo.ts');
    const { taskRepo } = await import('/src/db/taskRepo.ts');
    const { noteRepo } = await import('/src/db/noteRepo.ts');
    const { addDays } = await import('/src/core/dates.ts');
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const d = (n) => addDays(today, n);

    const home = await taskRepo.addProject('Home', 'green');
    const work = await taskRepo.addProject('Work', 'blue');
    const travel = await taskRepo.addProject('Travel', 'orange');
    const t = (title, over = {}) => taskRepo.addTask({ title, priority: 4, labels: [], reminders: [], createdAt: d(-3), ...over });
    await t('Renew passport', { dueDate: d(-1), priority: 1, projectId: travel.id });
    await t('Call the dentist', { dueDate: today, dueTime: '09:30', priority: 2 });
    await t('Review pull requests', { dueDate: today, dueTime: '14:00', projectId: work.id, priority: 3 });
    await t('Water the plants', { dueDate: today, projectId: home.id, recurrence: { freq: 'daily', interval: 1 } });
    await t('Plan weekend hike', { dueDate: today, projectId: home.id });
    await t('Quarterly report draft', { dueDate: d(2), projectId: work.id, priority: 1 });
    await t('Book train tickets', { dueDate: d(4), projectId: travel.id });
    await t('Pick up groceries', { dueDate: d(1), projectId: home.id, priority: 3 });

    const note = await noteRepo.add({
      title: 'Lisbon trip',
      pinned: true,
      projectId: travel.id,
      body: [
        '## Packing',
        '- [x] Passport',
        '- [x] Chargers',
        '- [ ] Rain jacket',
        '- [ ] Walking shoes',
        '',
        '## Ideas',
        '1. **Tram 28** early, before the crowds',
        '2. Pastéis de nata at *Manteigaria*',
        '3. Sunset at Miradouro da Graça',
        '',
        '| Day | Plan |',
        '| --- | --- |',
        '| Fri | Alfama & Castelo |',
        '| Sat | Sintra day trip |',
      ].join('\n'),
    });
    await noteRepo.add({ title: 'Book ideas', body: 'A lighthouse keeper who receives letters from the future.' });
    await noteRepo.add({ title: 'Meeting notes', projectId: work.id, body: '- Ship the widget release\n- Collect feedback from beta testers' });
    window.__noteId = note.id;

    const habit = (name, unit, plant, min, target, stretch, frequency = 'daily') =>
      repo.addHabit({ name, unit, plant, minimum: min, target, stretch, frequency, createdAt: d(-60) });
    const read = await habit('Read', 'pages', 'tulip', 5, 15, 30);
    const water = await habit('Drink water', 'glasses', 'fern', 4, 8, 10);
    const walk = await habit('Walk', 'steps', 'sunflower', 3000, 8000, 12000);
    const run = await habit('Run', 'km', 'lavender', 5, 10, 20, 'weekly');
    const meditate = await habit('Meditate', 'min', 'daisy', 5, 10, 20);
    // Sixty days of believable history: mostly on track, the odd miss, a long reading streak.
    let seedN = 7;
    const rnd = () => ((seedN = (seedN * 9301 + 49297) % 233280) / 233280);
    for (let i = 59; i >= 0; i--) {
      const day = d(-i);
      if (i < 24 || rnd() > 0.2) await repo.addEntry({ habitId: read, date: day, volume: Math.round(8 + rnd() * 24) });
      if (rnd() > 0.1) await repo.addEntry({ habitId: water, date: day, volume: Math.round(5 + rnd() * 5) });
      if (rnd() > 0.25) await repo.addEntry({ habitId: walk, date: day, volume: Math.round((4 + rnd() * 8) * 1000) });
      if (i % 3 === 0) await repo.addEntry({ habitId: run, date: day, volume: Math.round(3 + rnd() * 5) });
      if (rnd() > 0.35) await repo.addEntry({ habitId: meditate, date: day, volume: Math.round(5 + rnd() * 15) });
    }
    await repo.updateSettings({ reminderDismissedAt: today });
    // Keep the garden about the plants: the daily quote is off in these shots.
    (await import('/src/components/QuoteCard.tsx')).setQuoteHidden(true);
  });
}

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: scheme });
  await page.goto(base);
  await page.waitForLoadState('networkidle');
  await seed(page);
  const noteId = await page.evaluate(() => window.__noteId);
  const shot = async (name, path, prep) => {
    await page.goto(base + path);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(900);
    if (prep) await prep();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${name}.png` });
  };
  if (scheme === 'light') {
    await shot('1-today', '/');
    await shot('2-quick-add', '/', async () => {
      await page.click('.fab');
      await page.keyboard.type('Flights to Lisbon fri 9am #Travel p1', { delay: 10 });
    });
    await shot('3-note', `/notes/${noteId}`, () => page.mouse.click(5, 5));
    await shot('4-habits', '/habits');
    await shot('5-insights', '/habits/insights');
  } else {
    await shot('6-upcoming-dark', '/upcoming');
  }
  await page.close();
}
await browser.close();
console.log(`Screenshots written to ${out}`);
