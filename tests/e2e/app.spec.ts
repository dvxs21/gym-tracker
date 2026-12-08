import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const KEY = 'gym-tracker:workouts:v1';

async function at(page: Page, iso: string) {
  await page.clock.setFixedTime(new Date(iso));
}

async function open(page: Page) {
  await page.goto('./');
  await expect(page.locator('#hm-grid button.cell').first()).toBeVisible();
}

async function stats(page: Page) {
  return Promise.all(['#stat-days', '#stat-minutes', '#stat-exercises'].map((s) => page.locator(s).textContent()));
}

/** Stats count up/down with an animation, so wait for the final values. */
async function expectStats(page: Page, expected: string[]) {
  await expect.poll(() => stats(page)).toEqual(expected);
}

const cell = (page: Page, date: string) => page.locator(`#hm-grid button.cell[data-date="${date}"]`);

async function logWorkout(page: Page, w: { date?: string; minutes: string; exercises: string }) {
  await page.getByRole('button', { name: 'Log workout' }).click();
  const dialog = page.locator('#log-dialog');
  await expect(dialog).toBeVisible();
  if (w.date) await page.fill('#f-date', w.date);
  await page.fill('#f-minutes', w.minutes);
  await page.fill('#f-exercises', w.exercises);
  await dialog.getByRole('button', { name: 'Save' }).click();
}

async function stored(page: Page) {
  return page.evaluate((k) => localStorage.getItem(k), KEY);
}

test.describe('subpath production build', () => {
  test('loads all assets under /gym-tracker/ and survives a refresh', async ({ page }) => {
    const failures: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) failures.push(`${r.status()} ${r.url()}`);
    });
    page.on('pageerror', (e) => failures.push(`pageerror ${e.message}`));
    await at(page, '2026-12-08T10:00:00-08:00');
    await open(page);
    expect(page.url()).toContain('/gym-tracker/');
    await logWorkout(page, { minutes: '50', exercises: '7' });
    await expect(page.locator('#toast')).toHaveText(/Saved/);
    await page.reload();
    await expect(page.locator('#stat-minutes')).toHaveText('50');
    expect(failures).toEqual([]);
  });
});

test.describe('logging', () => {
  test.beforeEach(async ({ page }) => {
    await at(page, '2026-12-08T10:00:00-08:00');
  });

  test('log, edit, delete; totals and the day cell update immediately; reload preserves', async ({ page }) => {
    await open(page);
    await page.evaluate(() => localStorage.setItem('unrelated-app:settings', '{"theme":"light"}'));
    await expectStats(page, ['0', '0', '0']);
    await expect(page.locator('#day-detail')).toContainText('No workouts yet');

    await logWorkout(page, { minutes: '45', exercises: '6' });
    await expect(page.locator('#log-dialog')).toBeHidden();
    await expect(page.locator('#toast')).toHaveText('Saved Tue, Dec 8.');
    await expectStats(page, ['1', '45', '6']);
    await expect(cell(page, '2026-12-08')).toHaveClass(/\bl2\b/);
    await expect(cell(page, '2026-12-08')).toHaveAttribute('aria-label', /today: 45 minutes, 6 exercises/);
    await expect(page.locator('#day-detail')).toContainText('45 min');

    await page.reload();
    await expectStats(page, ['1', '45', '6']);
    expect(await page.evaluate(() => localStorage.getItem('unrelated-app:settings'))).toBe('{"theme":"light"}');

    // Edit
    await page.locator('#day-detail').getByRole('button', { name: 'Edit' }).click();
    await expect(page.locator('#log-title')).toHaveText('Edit workout');
    await expect(page.locator('#f-minutes')).toHaveValue('45');
    await page.fill('#f-minutes', '95');
    await page.fill('#f-exercises', '0');
    await page.locator('#log-dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#toast')).toHaveText('Updated Tue, Dec 8.');
    await expectStats(page, ['1', '95', '0']);
    await expect(cell(page, '2026-12-08')).toHaveClass(/\bl4\b/);

    // Primary button on an already-logged day edits it instead of duplicating
    await page.getByRole('button', { name: 'Log workout' }).click();
    await expect(page.locator('#log-title')).toHaveText('Edit workout');
    await expect(page.locator('#log-notice')).toBeVisible();
    await expect(page.locator('#f-minutes')).toHaveValue('95');
    await page.locator('#log-close').click();

    // Past date via picker
    await logWorkout(page, { date: '2026-12-02', minutes: '20', exercises: '3' });
    await expectStats(page, ['2', '115', '3']);
    await expect(cell(page, '2026-12-02')).toHaveClass(/\bl1\b/);
    expect(Object.keys(JSON.parse((await stored(page))!).entries)).toEqual(['2026-12-02', '2026-12-08']);

    // Delete with confirmation: cancel first, then confirm
    await cell(page, '2026-12-08').click();
    await page.locator('#day-detail').getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await page.locator('#confirm-cancel').click();
    await expectStats(page, ['2', '115', '3']);
    await page.locator('#day-detail').getByRole('button', { name: 'Delete' }).click();
    await page.locator('#confirm-ok').click();
    await expect(page.locator('#toast')).toHaveText('Deleted Tue, Dec 8.');
    await expectStats(page, ['1', '20', '3']);
    await expect(cell(page, '2026-12-08')).toHaveClass(/\bl0\b/);

    await page.reload();
    await expectStats(page, ['1', '20', '3']);
    expect(await page.evaluate(() => localStorage.getItem('unrelated-app:settings'))).toBe('{"theme":"light"}');
  });

  test('opens a past date directly from the heatmap', async ({ page }) => {
    await open(page);
    await cell(page, '2026-11-17').click();
    await expect(page.locator('#day-detail')).toContainText('Tuesday, November 17, 2026');
    await page.locator('#day-detail').getByRole('button', { name: 'Log this day' }).click();
    await expect(page.locator('#f-date')).toHaveValue('2026-11-17');
    await page.fill('#f-minutes', '61');
    await page.fill('#f-exercises', '4');
    await page.locator('#log-dialog').getByRole('button', { name: 'Save' }).click();
    await expect(cell(page, '2026-11-17')).toHaveClass(/\bl3\b/);
    await expectStats(page, ['0', '0', '0']); // November doesn't count toward December
  });

  test('validates fields', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Log workout' }).click();
    const save = page.locator('#log-dialog').getByRole('button', { name: 'Save' });
    for (const bad of ['0', '1.5', '-3', 'abc']) {
      await page.fill('#f-minutes', bad);
      await page.fill('#f-exercises', '2');
      await save.click();
      await expect(page.locator('#e-minutes')).toBeVisible();
      await expect(page.locator('#f-minutes')).toHaveAttribute('aria-invalid', 'true');
    }
    await page.fill('#f-minutes', '30');
    await page.fill('#f-exercises', '');
    await save.click();
    await expect(page.locator('#e-exercises')).toBeVisible();
    await page.fill('#f-date', '2026-12-09');
    await page.fill('#f-exercises', '0');
    await save.click();
    await expect(page.locator('#e-date')).toHaveText('Pick today or an earlier date.');
    expect(await stored(page)).toBeNull();
    await page.fill('#f-date', '2026-12-08');
    await save.click(); // zero exercises is valid (cardio day)
    await expect(page.locator('#log-dialog')).toBeHidden();
    await expectStats(page, ['1', '30', '0']);
  });

  test('a failed save shows an error, not success, and changes nothing', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = function () {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };
    });
    await open(page);
    await logWorkout(page, { minutes: '40', exercises: '5' });
    await expect(page.locator('#log-error')).toHaveText(/storage is full/i);
    await expect(page.locator('#log-dialog')).toBeVisible();
    await expect(page.locator('#toast')).toBeHidden();
    await expectStats(page, ['0', '0', '0']);
    await expect(cell(page, '2026-12-08')).toHaveClass(/\bl0\b/);
  });
});

test.describe('shading thresholds', () => {
  test('1–29, 30–59, 60–89, 90+ map to shades 1–4', async ({ page }) => {
    await at(page, '2026-12-08T10:00:00-08:00');
    await page.goto('./');
    const entries = {
      '2026-12-01': { minutes: 29, exercises: 1 },
      '2026-12-02': { minutes: 30, exercises: 1 },
      '2026-12-03': { minutes: 59, exercises: 1 },
      '2026-12-04': { minutes: 60, exercises: 1 },
      '2026-12-05': { minutes: 89, exercises: 1 },
      '2026-12-06': { minutes: 90, exercises: 1 },
    };
    await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [KEY, JSON.stringify({ version: 1, entries })]);
    await page.reload();
    const expected = { '2026-12-01': 1, '2026-12-02': 2, '2026-12-03': 2, '2026-12-04': 3, '2026-12-05': 3, '2026-12-06': 4 };
    for (const [date, level] of Object.entries(expected)) {
      await expect(cell(page, date)).toHaveClass(new RegExp(`\\bl${level}\\b`));
    }
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('dialog closes and stats update instantly', async ({ page }) => {
    await at(page, '2026-12-08T10:00:00-08:00');
    await open(page);
    await logWorkout(page, { minutes: '40', exercises: '3' });
    expect(await page.locator('#log-dialog').evaluate((d: HTMLDialogElement) => d.open)).toBe(false);
    expect(await stats(page)).toEqual(['1', '40', '3']);
  });
});

test.describe('calendar boundaries', () => {
  test('Sunday to Monday starts a new week column', async ({ page }) => {
    await at(page, '2026-12-06T23:50:00-08:00'); // Sunday
    await open(page);
    await logWorkout(page, { minutes: '35', exercises: '4' });
    const sunday = cell(page, '2026-12-06');
    await expect(sunday).toHaveCSS('grid-column-start', '52');
    await expect(sunday).toHaveCSS('grid-row-start', '8'); // row 1 = month labels, rows 2–8 = Mon–Sun
    await expect(page.locator('#hm-grid .is-future')).toHaveCount(0);
    await expect(cell(page, '2025-12-08')).toHaveCSS('grid-column-start', '1');

    await at(page, '2026-12-07T00:10:00-08:00'); // Monday
    await page.reload();
    await expect(cell(page, '2026-12-07')).toHaveCSS('grid-column-start', '52');
    await expect(cell(page, '2026-12-07')).toHaveCSS('grid-row-start', '2');
    await expect(cell(page, '2026-12-07')).toHaveClass(/is-today/);
    await expect(page.locator('#hm-grid .is-future')).toHaveCount(6);
    await expect(page.locator('#hm-grid button.cell')).toHaveCount(51 * 7 + 1);
    await expect(sunday).toHaveCSS('grid-column-start', '51');
    await expect(sunday).toHaveClass(/\bl2\b/);
    await expect(cell(page, '2025-12-08')).toHaveCount(0); // oldest week dropped off
    await expectStats(page, ['1', '35', '4']);
  });

  test('month boundary resets monthly totals, including at midnight without reload', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-30T23:58:00-08:00') });
    await open(page);
    await logWorkout(page, { minutes: '30', exercises: '5' });
    await expectStats(page, ['1', '30', '5']);
    await expect(page.locator('#month-name')).toHaveText('November 2026');

    await page.clock.fastForward('05:00'); // past midnight into December
    await expect(page.locator('#month-name')).toHaveText('December 2026');
    await expectStats(page, ['0', '0', '0']);
    await expect(cell(page, '2026-12-01')).toHaveClass(/is-today/);
    await expect(cell(page, '2026-11-30')).toHaveClass(/\bl2\b/); // 30 min is the 30–59 shade

    await logWorkout(page, { minutes: '70', exercises: '8' });
    await expectStats(page, ['1', '70', '8']);
    expect(Object.keys(JSON.parse((await stored(page))!).entries)).toEqual(['2026-11-30', '2026-12-01']);
  });
});

test.describe('time zones', () => {
  test.use({ timezoneId: 'Pacific/Auckland' });
  test('stores the local day east of UTC (UTC is still the previous day)', async ({ page }) => {
    await at(page, '2026-12-08T07:00:00+13:00'); // 2026-12-07T18:00Z
    await open(page);
    await logWorkout(page, { minutes: '25', exercises: '2' });
    expect(Object.keys(JSON.parse((await stored(page))!).entries)).toEqual(['2026-12-08']);
    await expect(cell(page, '2026-12-08')).toHaveClass(/is-today/);
  });
});

test.describe('time zones west', () => {
  test('stores the local day west of UTC (UTC is already the next day)', async ({ page }) => {
    await at(page, '2026-12-08T23:30:00-08:00'); // 2026-12-09T07:30Z
    await open(page);
    await logWorkout(page, { minutes: '25', exercises: '2' });
    expect(Object.keys(JSON.parse((await stored(page))!).entries)).toEqual(['2026-12-08']);
  });
});

test.describe('backup', () => {
  const seed = {
    version: 1,
    entries: {
      '2026-11-30': { minutes: 95, exercises: 0 },
      '2026-12-01': { minutes: 40, exercises: 5 },
      '2026-12-08': { minutes: 45, exercises: 6 },
    },
  };

  test.beforeEach(async ({ page }) => {
    await at(page, '2026-12-08T10:00:00-08:00');
    await page.goto('./');
    await page.evaluate(
      ([k, v]) => {
        localStorage.setItem(k!, v!);
        localStorage.setItem('unrelated-app:token', 'abc');
      },
      [KEY, JSON.stringify(seed)],
    );
    await page.reload();
  });

  test('export then import round-trips the data', async ({ page }, info) => {
    await expectStats(page, ['2', '85', '11']);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('gym-tracker-backup-2026-12-08.json');
    const file = info.outputPath('backup.json');
    await download.saveAs(file);
    const json = JSON.parse(await readFile(file, 'utf8'));
    expect(json.app).toBe('gym-tracker');
    expect(json.version).toBe(1);
    expect(json.entries).toEqual([
      { date: '2026-11-30', minutes: 95, exercises: 0 },
      { date: '2026-12-01', minutes: 40, exercises: 5 },
      { date: '2026-12-08', minutes: 45, exercises: 6 },
    ]);

    // Change local data, then restore from the backup.
    await cell(page, '2026-12-01').click();
    await page.locator('#day-detail').getByRole('button', { name: 'Delete' }).click();
    await page.locator('#confirm-ok').click();
    await logWorkout(page, { date: '2026-12-03', minutes: '10', exercises: '1' });
    await expectStats(page, ['2', '55', '7']);

    await page.locator('#import-file').setInputFiles(file);
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await expect(page.locator('#confirm-body')).toContainText('Your 3 workouts in this browser');
    await expect(page.locator('#confirm-body')).toContainText('with 3 workouts from "backup.json"');
    await page.locator('#confirm-ok').click();
    await expect(page.locator('#toast')).toHaveText('Imported 3 workouts.');
    await expectStats(page, ['2', '85', '11']);
    await expect(cell(page, '2026-12-03')).toHaveClass(/\bl0\b/);
    await page.reload();
    await expectStats(page, ['2', '85', '11']);
    expect(JSON.parse((await stored(page))!)).toEqual(seed);
    expect(await page.evaluate(() => localStorage.getItem('unrelated-app:token'))).toBe('abc');
  });

  test('cancelling the replace confirmation keeps current data', async ({ page }, info) => {
    const file = info.outputPath('other.json');
    await writeFile(
      file,
      JSON.stringify({ app: 'gym-tracker', version: 1, exportedAt: '', entries: [{ date: '2026-12-05', minutes: 20, exercises: 2 }] }),
    );
    const before = await stored(page);
    await page.locator('#import-file').setInputFiles(file);
    await page.locator('#confirm-cancel').click();
    expect(await stored(page)).toBe(before);
    await expectStats(page, ['2', '85', '11']);
  });

  const invalid: Array<[string, string]> = [
    ['not JSON', '{"app":"gym-tracker", nope'],
    ['wrong app', JSON.stringify({ app: 'other', version: 1, entries: [] })],
    [
      'one bad entry among good ones',
      JSON.stringify({
        app: 'gym-tracker',
        version: 1,
        exportedAt: '',
        entries: [
          { date: '2026-12-02', minutes: 30, exercises: 3 },
          { date: '2026-12-04', minutes: 0, exercises: 3 },
        ],
      }),
    ],
    [
      'duplicate dates',
      JSON.stringify({
        app: 'gym-tracker',
        version: 1,
        exportedAt: '',
        entries: [
          { date: '2026-12-02', minutes: 30, exercises: 3 },
          { date: '2026-12-02', minutes: 40, exercises: 3 },
        ],
      }),
    ],
  ];
  for (const [name, content] of invalid) {
    test(`invalid import leaves data untouched: ${name}`, async ({ page }, info) => {
      const file = info.outputPath('bad.json');
      await writeFile(file, content);
      const before = await stored(page);
      await page.locator('#import-file').setInputFiles(file);
      await expect(page.locator('#toast')).toHaveText(/Nothing was changed/);
      await expect(page.locator('#toast')).toHaveAttribute('role', 'alert');
      await expect(page.locator('#confirm-dialog')).toBeHidden();
      expect(await stored(page)).toBe(before);
      await expectStats(page, ['2', '85', '11']);
      expect(await page.evaluate(() => localStorage.getItem('unrelated-app:token'))).toBe('abc');
    });
  }

  test('unreadable stored data is not overwritten', async ({ page }) => {
    await page.evaluate((k) => localStorage.setItem(k, '{broken'), KEY);
    await page.reload();
    await expect(page.locator('#banner')).toBeVisible();
    await logWorkout(page, { minutes: '30', exercises: '1' });
    await expect(page.locator('#log-error')).toBeVisible();
    expect(await stored(page)).toBe('{broken');
  });
});

test.describe('keyboard', () => {
  test('grid takes one tab stop; arrows move; Enter opens the selected day', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard test runs on desktop');
    await at(page, '2026-12-08T10:00:00-08:00');
    await open(page);
    await page.getByRole('button', { name: 'Log workout' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveAttribute('data-date', '2026-12-08');
    await expect(page.locator('#hm-grid [tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator(':focus')).toHaveAttribute('data-date', '2026-12-01');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(':focus')).toHaveAttribute('data-date', '2026-11-30');
    await expect(page.locator('#day-detail')).toContainText('Monday, November 30, 2026');
    await page.keyboard.press('Control+Home');
    await expect(page.locator(':focus')).toHaveAttribute('data-date', '2025-12-15');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('PageUp');
    await expect(page.locator(':focus')).toHaveAttribute('data-date', '2026-11-10');
    await page.keyboard.press('Enter');
    await expect(page.locator('#log-dialog')).toBeVisible();
    await expect(page.locator('#f-date')).toHaveValue('2026-11-10');
    await page.keyboard.press('Escape');
    await expect(page.locator('#log-dialog')).toBeHidden();
    // Tab leaves the grid in one step.
    await page.locator('#hm-grid [tabindex="0"]').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).not.toHaveClass(/cell/);
  });
});

test.describe('phone layout', () => {
  test('only the heatmap scrolls sideways and it starts at the latest week', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone-only check');
    await at(page, '2026-12-08T10:00:00-08:00');
    await open(page);
    const m = await page.evaluate(() => {
      const sc = document.getElementById('hm-scroll')!;
      window.scrollTo(400, 0);
      return {
        docWidth: document.documentElement.scrollWidth,
        vw: window.innerWidth,
        pageScrollX: window.scrollX,
        gridScrollable: sc.scrollWidth > sc.clientWidth,
        atEnd: Math.abs(sc.scrollLeft + sc.clientWidth - sc.scrollWidth) <= 2,
      };
    });
    expect(m.docWidth).toBeLessThanOrEqual(m.vw);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /maximum-scale=1, user-scalable=no/);
    expect(m.pageScrollX).toBe(0);
    expect(m.gridScrollable).toBe(true);
    expect(m.atEnd).toBe(true);
    await expect(cell(page, '2026-12-08')).toBeInViewport();

    // The three stats share one row in equal columns.
    const boxes = await Promise.all(
      ['#stat-days', '#stat-minutes', '#stat-exercises'].map((s) => page.locator(s).locator('..').boundingBox()),
    );
    expect(new Set(boxes.map((b) => Math.round(b!.y))).size).toBe(1);
    expect(new Set(boxes.map((b) => Math.round(b!.width))).size).toBe(1);

    // Sheet keeps date, both fields and Save on screen together.
    await page.getByRole('button', { name: 'Log workout' }).click();
    for (const s of ['#f-date', '#f-minutes', '#f-exercises', '#log-save']) {
      await expect(page.locator(s)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.locator('#f-minutes')).toHaveAttribute('inputmode', 'numeric');
    await expect(page.locator('#f-exercises')).toHaveAttribute('inputmode', 'numeric');
  });
});
