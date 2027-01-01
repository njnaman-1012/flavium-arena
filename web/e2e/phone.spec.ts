import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { change } from '../src/sync/change';
import { addDemoFestival } from '../tests/demoFestival';
import { SCREENS } from './screens';
import { sport, startFestival, write } from './server';

test.beforeEach(async ({ page }) => {
  await startFestival();
  await page.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
});

/** Everything this site has stored on the phone, as text. */
const storage = (page: Page) => page.evaluate(async () => {
  const open = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let text = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie;
  for (const { name } of await indexedDB.databases()) {
    const db = await open(indexedDB.open(name!));
    for (const store of db.objectStoreNames) {
      const from = db.transaction(store).objectStore(store);
      text += JSON.stringify([store, await open(from.getAllKeys())]);
      text += JSON.stringify(await open(db.transaction(store).objectStore(store).getAll()));
    }
    db.close();
  }
  return text;
});

const ready = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

test('the four tabs, and live changes without reloading', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => {
    // WebKit on Windows sometimes loses a request it repeats by itself; iPhones use another
    // network layer. Everything else counts.
    if (m.type() === 'error' && !m.text().includes('rewinding of the data stream')) {
      problems.push(m.text());
    }
  });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  await ready(page);
  await expect(page.getByText('New version, tap to reload'), 'not on the first visit').toBeHidden();
  await expect(page.getByText(/^Good (morning|afternoon|evening)$/)).toBeVisible();
  await page.getByRole('link', { name: 'Discover' }).click();
  await expect(page).toHaveURL(/\/discover$/);
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('listitem').first()).toContainText('Athletics1 category');
  await write([sport('chess', 'Chess')]);
  await expect(page.getByRole('listitem')).toHaveCount(4);
  await write([change('sports', 'chess', null)]);
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('link', { name: 'Matches' }).click();
  await expect(page.getByRole('heading', { name: 'Matches' })).toBeVisible();
  await page.getByRole('link', { name: 'More' }).click();
  await expect(page.getByText('Synced')).toBeVisible();
  await page.getByRole('link', { name: /Sync status/ }).click();
  await expect(page.getByRole('heading', { name: 'Online' })).toBeVisible();
  await expect(page.getByText(/Last synced: \d{4}-\d\d-\d\d \d\d:\d\d/)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Profile Settings' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('a visitor\'s phone stores nothing private', async ({ page }) => {
  await page.goto('/discover');
  await expect(page.getByRole('listitem')).toHaveCount(3);
  const stored = await storage(page);
  expect(stored).toContain('IT Lions');
  for (const hidden of ['9000000001', 'flavium.test', 'hidden.invalid', 'asoo', 'IT Waiting',
    'Parent One', 'audit-1']) {
    expect(stored, hidden).not.toContain(hidden);
  }
});

test('names are shown as text and cannot run anything', async ({ page }) => {
  const nasty = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>';
  await write([sport('nasty', nasty)]);
  await page.goto('/discover');
  await expect(page.getByText(nasty)).toBeVisible();
  // Even a script that somehow got into the page is refused by the browser.
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.hacked = 2';
    document.body.append(script);
    const button = document.createElement('button');
    button.setAttribute('onclick', 'window.hacked = 3');
    document.body.append(button);
    button.click();
    return (window as unknown as { hacked?: number }).hacked;
  });
  expect(ran).toBeUndefined();
  // Nor can it send anything to another address.
  await expect(page.evaluate(() => fetch('http://127.0.0.1:5999/steal'))).rejects.toThrow();
});

test('no other site can show the app inside itself', async ({ page }) => {
  const other = createServer((_, answer) => answer.setHeader('Content-Type', 'text/html')
    .end('<iframe src="http://127.0.0.1:5000/" width="300" height="300"></iframe>'));
  await new Promise<void>((resolve) => other.listen(5998, '127.0.0.1', resolve));
  await page.goto('http://127.0.0.1:5998/');
  await page.waitForTimeout(1500);
  expect(await page.frameLocator('iframe').locator('#app').count()).toBe(0);
  // The same page does show a site that allows it, so the test can tell the difference.
  await page.evaluate(() => { document.querySelector('iframe')!.src = '/allowed'; });
  await expect.poll(() => page.frames().some((f) => f.url().endsWith('/allowed'))).toBe(true);
  other.close();
});

test('every answer carries the security headers', async ({ request }) => {
  for (const path of ['/', '/discover', '/sw.js', '/manifest.webmanifest', '/icons/icon-180.png']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy'], path).toContain("default-src 'none'");
    expect(headers['x-frame-options'], path).toBe('DENY');
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe('no-referrer');
    expect(headers['permissions-policy'], path).toContain('camera=()');
    expect(headers['cache-control'], path).toContain('no-cache');
  }
});

test('it can be put on the Home Screen', async ({ page, request }) => {
  await page.goto('/');
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Flavium Arena', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).headers()['content-type']).toBe('image/png');
  }
  const size = await page.evaluate(async () => {
    const picture = new Image();
    picture.src = document.querySelector<HTMLLinkElement>('link[rel=apple-touch-icon]')!.href;
    await picture.decode();
    return picture.width;
  });
  expect(size).toBe(180);
  await expect(page).toHaveTitle('Flavium Arena');
});

test('it opens without internet and catches up afterwards', async ({ page, context }) => {
  await page.goto('/discover');
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await ready(page);
  await expect.poll(() => storage(page)).toContain('Football');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText(/^You are offline\. You can keep working/)).toBeVisible();
  await write([sport('chess', 'Chess')]);
  await context.setOffline(false);
  await expect(page.getByRole('listitem')).toHaveCount(4, { timeout: 20_000 });
  await expect(page.getByText(/^You are offline/)).toBeHidden();
});

test('a new version waits until the person wants it', async ({ page }) => {
  const original = readFileSync('dist/sw.js', 'utf8');
  await page.goto('/more');
  await ready(page);
  try {
    writeFileSync('dist/sw.js', original.replace(/'app-\w+'/, "'app-newer'"));
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    const message = page.getByRole('button', { name: 'New version, tap to reload' });
    await expect(message).toBeVisible();
    expect(await page.evaluate(() => caches.keys())).toHaveLength(2);
    await message.click();
    await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => [])).toEqual(['app-newer']);
    await expect(message).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Profile Settings' })).toBeVisible();
  } finally {
    writeFileSync('dist/sw.js', original);
  }
});

test('it works in one tab at a time, and the other one can take over', async ({ page, context }) => {
  await page.goto('/discover');
  await expect(page.getByRole('listitem')).toHaveCount(3);
  const second = await context.newPage();
  await second.goto('/discover');
  await expect(second.getByText('Flavium Arena is open in another tab')).toBeVisible();
  await second.getByRole('button', { name: 'Use it here' }).click();
  await expect(second.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText('Flavium Arena is open in another tab')).toBeVisible();
  await page.getByRole('button', { name: 'Use it here' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(3);
});

test('the whole festival loads and is kept: 1,045 registrations and 268 fixtures', async ({ page, context }) => {
  const teams = Array.from({ length: 1045 }, (_, i) => change('registrations', `r${i}`, {
    id: `r${i}`, category_id: 'mile', name: `Runner number ${i}`, contact_name: 'Somebody',
    contact_phone: '9000000001', members: '', status: 'APPROVED', created_at: 1, branch_id: 'it',
    year: 2, team_label: '', logo_path: '',
  }));
  const fixtures = Array.from({ length: 268 }, (_, i) => change('matches', `m${i}`, {
    id: `m${i}`, category_id: 'mile', team_a_id: `r${i}`, team_b_id: `r${i + 1}`, match_date: 'TBD',
    match_time: '', venue: '', round: 'Round 1', status: 'UPCOMING', score_a: null, score_b: null,
    score_note: '', is_final: 0, assigned_to: 'asoo', updated_at: 1, updated_by: 'core', version: 1,
    external_url: '', current_period: 0, pen_a: null, pen_b: null,
  }));
  for (const rows of [teams.slice(0, 500), teams.slice(500), fixtures, [sport('last', 'Zorbing')]]) {
    await write(rows);
  }
  const start = Date.now();
  await page.goto('/discover');
  await expect(page.getByText('Zorbing')).toBeVisible({ timeout: 20_000 });
  const shown = Date.now() - start;
  await expect.poll(() => storage(page), { timeout: 10_000 }).toContain('Runner number 1044');
  console.log(`      shown after ${shown} ms, stored after ${Date.now() - start} ms`);
  await ready(page);
  await context.setOffline(true);
  const again = Date.now();
  await page.reload();
  await expect(page.getByText('Zorbing')).toBeVisible();
  console.log(`      opened again without internet in ${Date.now() - again} ms`);
});

for (const width of [320, 390, 430]) {
  test(`every screen fits a phone that is ${width} wide`, async ({ page }) => {
    test.setTimeout(90_000);
    await startFestival((db) => {
      addDemoFestival(db);
      db.insert('sports', { id: 'long', name: 'Averyveryverylongsportnamewithoutanyspaces', template_key: 'custom' });
    });
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/discover');
    await expect(page.getByRole('listitem')).toHaveCount(10);
    for (const { path } of SCREENS.filter((screen) => !screen.then)) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const over = await page.evaluate(() => [document.documentElement, document.querySelector('main')!]
        .some((e) => e.scrollWidth > e.clientWidth));
      expect(over, path).toBe(false);
    }
  });
}

test('the first opening explains the app once', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Every Sport in One Place' })).toBeVisible();
  await page.getByRole('button', { name: 'Explore the festival' })
    .or(page.getByRole('link', { name: 'Explore the festival' })).click();
  await expect(page.getByText(/^Good (morning|afternoon|evening)$/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^Good (morning|afternoon|evening)$/)).toBeVisible();
  await page.context().close();
});

test('going back returns to the same place in the list', async ({ page }) => {
  await startFestival(addDemoFestival);
  await page.goto('/matches/results');
  const last = page.getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  const before = await page.getByRole('main').evaluate((main) => main.scrollTop);
  expect(before).toBeGreaterThan(200);
  await last.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Match details' }).or(page.locator('.scoreboard')).first())
    .toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/matches\/results$/);
  await expect.poll(() => page.getByRole('main').evaluate((main) => main.scrollTop)).toBeCloseTo(before, -1);
});

test('a link to a screen goes back to the screen above it', async ({ page }) => {
  await startFestival(addDemoFestival);
  await page.goto('/standings/foot');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Standings' })).toBeHidden();
  await page.goto('/match/does-not-exist');
  await expect(page.getByRole('main')).toBeVisible();
});

test('a new score shows while the match is open', async ({ page }) => {
  await startFestival(addDemoFestival);
  await page.goto('/match/f4');
  await expect(page.locator('.scoreboard')).toContainText('1 - 1');
  await write([change('matches', 'f4', {
    id: 'f4', category_id: 'foot', team_a_id: 'foot-ce', team_b_id: 'foot-extc', match_date: '2027-01-16',
    match_time: '16:00', venue: 'Main Ground', round: 'League', status: 'LIVE', score_a: 2, score_b: 1,
    score_note: '', is_final: 0, updated_at: 9, updated_by: 'core', version: 2, external_url: '',
    current_period: 2, pen_a: null, pen_b: null, assigned_to: null,
  })]);
  await expect(page.locator('.scoreboard')).toContainText('2 - 1');
});

test('matches can be filtered and fixtures searched', async ({ page }) => {
  await startFestival(addDemoFestival);
  await page.goto('/matches');
  await expect.poll(() => page.getByRole('main').getByRole('listitem').count()).toBeGreaterThan(4);
  await page.getByRole('button', { name: /filter/i }).first().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'pictures/web/filters.png' });
  await sheet.getByText('Chess', { exact: true }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await page.goto('/fixtures');
  await page.getByPlaceholder('Search team, sport, venue or round').fill('indoor hall');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
});
