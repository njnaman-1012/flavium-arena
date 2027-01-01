import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { logIn, shown, steadyNetwork } from './people';
import { ORGANISER_SCREENS } from './organiserScreens';
import { lines } from './screens';
import { PEOPLE, startWithPeople, type Person } from './server';

/**
 * What the organisers see, line for line as on Android, which android-record.spec.ts wrote down.
 * DIFFERENT says what is another way on purpose: the lines on Android, and those of the web app.
 */
const android = JSON.parse(readFileSync('e2e/android-organiser-screens.json', 'utf8')) as Record<string, string[]>;
const BANNER = ['POINTS TABLES', 'Who is on top?', 'Standings change as soon as a result is finalised.'];
// Android tells these roles a placeholder instead of their own address.
const more = (who: string): [string[], string[]] => [
  ['Permission self-test', `${who} | ${PEOPLE_MAIL[who]}@hidden.invalid`], [`${who} | ${PEOPLE_MAIL[who]}@flavium.test`]];
const PEOPLE_MAIL: Record<string, string> = { 'Asoo Core': 'asoo', Coach: 'coach', 'Branch CR, Information Technology': 'cr' };
// Holding a finger on a date selects text on an iPhone, so there is a button.
const DEADLINE: [string[], string[]] = [['Registration deadline (long-press to clear)'], ['Registration deadline']];
const DIFFERENT: Record<string, [string[], string[]]> = {
  // Android draws the second banner only when somebody swipes to it.
  'faculty-home': [[], BANNER], 'asoo-home': [[], BANNER], 'coach-home': [[], BANNER], 'cr-home': [[], BANNER],
  // The self-test is only in the test build of Android.
  'faculty-more': [['Permission self-test'], []], 'core-more': [['Permission self-test'], []],
  'asoo-more': more('Asoo Core'), 'coach-more': more('Coach'), 'cr-more': more('Branch CR, Information Technology'),
  'faculty-category-edit': DEADLINE, 'faculty-category-add': DEADLINE,
  // On Android "TBD" and "no time" are buttons of its own date window.
  'faculty-fixture-add': [[], ['TBD', 'Clear']], 'faculty-fixture-edit': [[], ['TBD']],
  // The scoring panel and the history come with stage 4.
  'faculty-match': [['Run this match', 'Live', 'Set status', 'IT Y2', '1', '−', '+', 'CS Y3', '0',
    'Score details', 'Score history', '1970-01-01 05:30  Asoo', '1970-01-01 05:30 Asoo', 'SCORE: -> 1 - 0',
    'SCORE:  -> 1 - 0'], ['IT Y2']],
};

test.use({ viewport: { width: 411, height: 866 }, deviceScaleFactor: 2.625, serviceWorkers: 'block' });

for (const who of ['visitor', ...Object.keys(PEOPLE)] as (Person | 'visitor')[]) {
  test(`the same as Android for ${who}`, async ({ page }) => {
    test.setTimeout(90_000);
    await Promise.all([startWithPeople(), steadyNetwork(page)]);
    await page.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
    if (who !== 'visitor') {
      await logIn(page, who);
    }
    for (const { name, path, then } of ORGANISER_SCREENS.filter((screen) => screen.who === who)) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      for (const text of then) {
        await page.getByText(text, { exact: true }).first().click();
      }
      const [theirs, ours] = DIFFERENT[name] ?? [[], []];
      const expected = android[name]!.filter((line) => !theirs.includes(line));
      await expect.soft(async () => {
        expect(lines(await shown(page)).filter((line) => !ours.includes(line)), name).toEqual(expected);
      }).toPass({ timeout: 3000 });
      await page.screenshot({ path: `pictures/web/${name}.png` });
    }
  });
}
