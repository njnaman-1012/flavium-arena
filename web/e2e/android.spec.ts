import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addDemoFestival } from '../tests/demoFestival';
import { lines, SCREENS, type Screen } from './screens';
import { startFestival } from './server';

/**
 * Every visitor screen shows line for line what the Android app shows with the same festival.
 * android-screens.json was written down from the real Android app by scripts/read-android.mjs.
 */
const android = JSON.parse(readFileSync('e2e/android-screens.json', 'utf8')) as Record<string, string[]>;

/** What is different on purpose: the line on Android, and the line in the web app. */
const DIFFERENT: Record<string, [string[], string[]]> = {
  // Android draws the second banner only when somebody swipes to it.
  home: [[], ['POINTS TABLES', 'Who is on top?', 'Standings change as soon as a result is finalised.']],
  // Only in the test build of Android.
  more: [['Permission self-test'], []],
};

// The screen of the Android emulator, so that the pictures of both can be put side by side.
test.use({ viewport: { width: 411, height: 866 }, deviceScaleFactor: 2.625 });
test.beforeAll(() => startFestival(addDemoFestival));
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('welcome-seen', '1')));

async function open(page: Page, { path, then = [] }: Screen): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible();
  if (path === '/' && then.length > 0) {
    await expect(page.locator('.tiles li').first()).toBeVisible(); // the festival has arrived
  }
  for (const text of then) {
    await page.getByText(text, { exact: true }).first().click();
  }
}

/** The text on the screen from top to bottom, with the chosen values and hints of fields. */
const shown = (page: Page) => page.evaluate(() => {
  const text: string[] = [];
  const read = (element: Element) => {
    if (element.matches('.unseen, script, style, datalist')
      || (element instanceof HTMLDialogElement && !element.open)) {
      return;
    }
    if (element instanceof HTMLInputElement) {
      text.push(element.value && element.type === 'search' ? element.value : element.placeholder);
    } else if (element instanceof HTMLSelectElement) {
      text.push(element.selectedOptions[0]?.text ?? '');
    } else if (element.children.length === 0) {
      text.push((element as HTMLElement).innerText ?? '');
    } else {
      for (const node of element.childNodes) {
        if (node instanceof Element) {
          read(node);
        } else {
          text.push(node.textContent ?? '');
        }
      }
    }
  };
  read(document.querySelector('dialog[open]') ?? document.querySelector('#app')!);
  return text.join('\n');
});

for (const screen of SCREENS) {
  test(`the same as Android: ${screen.name}`, async ({ page }) => {
    const [theirs, ours] = DIFFERENT[screen.name] ?? [[], []];
    const expected = android[screen.name]!.filter((line) => !theirs.includes(line));
    await open(page, screen);
    await expect(async () => {
      expect(lines(await shown(page)).filter((line) => !ours.includes(line))).toEqual(expected);
    }).toPass({ timeout: 4000 });
    await page.screenshot({ path: `pictures/web/${screen.name}.png` });
  });
}
