import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { devices, expect, test, webkit, type BrowserContext, type Page } from '@playwright/test';
import { build } from 'vite';
import type { LocalDb } from '../src/data/localDb';

// Real WebKit, in a normal window with its data in a folder, closed right after a change.
// The folder must have a short name: Windows refuses paths over 260 characters, and WebKit
// then cannot store the files of the app (that is why a normal window once seemed to hang).

type Win = Window & { db: LocalDb; ready: Promise<{ value: string; waiting: number }> };
const ADDRESS = 'http://127.0.0.1:5997/';
const FOLDER = join(import.meta.dirname, '../test-results/p');
let server: Server;

test.beforeAll(async () => {
  const result = await build({
    configFile: false, logLevel: 'silent',
    build: { write: false, lib: { entry: join(import.meta.dirname, 'closing/page.ts'), formats: ['es'] } },
  });
  const code = (Array.isArray(result) ? result[0]! : result as { output: { code?: string }[] }).output
    .map((file) => ('code' in file ? file.code : '')).join('\n');
  server = createServer((request, response) => {
    const script = request.url === '/page.js';
    response.setHeader('Content-Type', script ? 'text/javascript' : 'text/html');
    response.end(script ? code : '<script type="module" src="/page.js"></script>');
  }).listen(5997, '127.0.0.1');
});
test.afterAll(() => server.close());

/** What ran before: the browser of the other tests, which has to stay alive. */
let others = new Set<number>();
const launch = (name: string) => {
  others = new Set(processes(process.pid).map((p) => p.id));
  mkdirSync(join(FOLDER, name), { recursive: true });
  return webkit.launchPersistentContext(join(FOLDER, name), devices['iPhone 13']);
};
const openPage = async (context: BrowserContext, query = ''): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(ADDRESS + query);
  return page;
};
const ready = (page: Page) => page.waitForFunction(() => (window as unknown as Win).ready !== undefined)
  .then(() => page.evaluate(() => (window as unknown as Win).ready));
const change = (page: Page, value: string) => page.evaluate((v) => {
  (window as unknown as Win).db.update('sports', 's0', { description: v });
}, value);

/** The processes of this WebKit only: found by their parent, never by name alone. */
function processes(parent: number): { id: number; name: string }[] {
  const list = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command',
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress',
  ], { encoding: 'utf8', maxBuffer: 1e8 })) as { ProcessId: number; ParentProcessId: number; Name: string }[];
  const below = (id: number): { id: number; name: string }[] => list
    .filter((p) => p.ParentProcessId === id && p.ProcessId !== id)
    .flatMap((p) => [{ id: p.ProcessId, name: p.Name }, ...below(p.ProcessId)]);
  return below(parent);
}

test.beforeEach(() => rmSync(FOLDER, { recursive: true, force: true }));

test('reloading in the same moment as the change, 15 times', async () => {
  const context = await launch('a');
  const page = await openPage(context);
  await ready(page);
  for (let i = 0; i < 15; i++) {
    await Promise.all([page.waitForEvent('load'), page.evaluate((v) => {
      (window as unknown as Win).db.update('sports', 's0', { description: v });
      location.reload();
    }, `reload ${i}`)]);
    expect(await ready(page)).toEqual({ value: `reload ${i}`, waiting: 1 });
  }
  await context.close();
});

test('closing the page right after the change, 10 times', async () => {
  const context = await launch('b');
  for (let i = 0; i < 10; i++) {
    const page = await openPage(context);
    await ready(page);
    await change(page, `closed ${i}`);
    await page.close();
    const again = await openPage(context);
    expect((await ready(again)).value).toBe(`closed ${i}`);
    await again.close();
  }
  await context.close();
});

/** Ends this WebKit the hard way, as when a phone kills the app or the browser crashes. */
async function kill(context: BrowserContext): Promise<void> {
  const mine = processes(process.pid).filter((p) => /webkit|playwright/i.test(p.name) && !others.has(p.id));
  expect(mine.length).toBeGreaterThan(1);
  for (const { id } of mine) {
    try { process.kill(id, 'SIGKILL'); } catch { /* already gone with its parent */ }
  }
  await context.close().catch(() => {});
}

test('killing every process of WebKit right after the change', async () => {
  let context = await launch('c');
  await ready(await openPage(context));
  for (const wait of [0, 0, 0, 100]) {
    const value = `killed ${Math.random()}`;
    await change(context.pages().at(-1)!, value);
    await new Promise((resolve) => setTimeout(resolve, wait));
    await kill(context);
    context = await launch('c');
    expect((await ready(await openPage(context))).value).toBe(value);
  }
  await context.close();
});

for (const query of ['', '?unsafe']) {
  test(`killed before the database could store anything: ${query ? 'lost without the notes' : 'kept'}`, async () => {
    let context = await launch('d');
    const page = await openPage(context, query);
    const before = (await ready(page)).value;
    // The page makes the change and then does not answer any more, so IndexedDB cannot finish.
    page.evaluate(() => {
      (window as unknown as Win).db.update('sports', 's0', { description: 'the last change' });
      for (const end = Date.now() + 30_000; Date.now() < end;);
    }).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await kill(context);
    context = await launch('d');
    const found = await ready(await openPage(context, query));
    expect(found).toEqual(query ? { value: before, waiting: 0 } : { value: 'the last change', waiting: 1 });
    await context.close();
  });
}
