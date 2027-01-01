import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import * as android from './androidPhone';
import { ORGANISER_SCREENS } from './organiserScreens';
import { lines } from './screens';
import { emailOf, PASSWORD, PEOPLE, startWithPeople, type Person } from './server';

// Writes down what the real Android app shows the organisers, for organisers-android.spec.ts:
//   EMULATED_PROJECT=flavium-arena npx playwright test e2e/android-record.spec.ts
// Every line goes to e2e/android-organiser-screens.json, the pictures to pictures/android/.
// Screens that are already in the file are left out: remove one from it to read it again.

const FILE = 'e2e/android-organiser-screens.json';
test.skip(process.env.EMULATED_PROJECT !== 'flavium-arena', 'needs the Android emulator');
test.afterAll(() => { android.shell('wm size reset; wm density reset'); });
const TALL = 'wm size 1080x6000; wm density 200';

for (const who of ['visitor', ...Object.keys(PEOPLE)] as (Person | 'visitor')[]) {
  test(`record ${who}`, async () => {
    test.setTimeout(570_000);
    const done = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string[]> : {};
    const wanted = ORGANISER_SCREENS.filter((screen) => screen.who === who && !done[screen.name]);
    if (wanted.length === 0) {
      return;
    }
    mkdirSync('pictures/android', { recursive: true });
    await startWithPeople();
    await android.fresh();
    if (who !== 'visitor') {
      await android.logIn(`${PEOPLE[who]} Login`, emailOf(who), PASSWORD);
      await android.see(/^Good /, 60);
    }
    await android.see('IT Lions vs CS Tigers', 60);
    const open = async (taps: string[]) => {
      android.start();
      await android.see(/^Good /);
      for (const text of taps) {
        await android.tap(text);
      }
      await android.wait(600);
    };
    for (const { name, taps } of wanted) {
      android.shell(TALL);
      await open(taps);
      const text = lines(await android.words());
      // The picture is taken on the normal screen. A pop-up does not survive the change of size.
      await android.normalSize();
      if (/-(login-form|logout|password|account|account-add|mine|team)$/.test(name)) {
        android.shell(TALL);
        await open(taps.slice(0, -1));
        await android.normalSize();
        await android.scrollAndTap(taps.at(-1)!);
        await android.wait(600);
      }
      writeFileSync(`pictures/android/${name}.png`, android.picture());
      done[name] = text;
      writeFileSync(FILE, `${JSON.stringify(done, null, 1)}\n`);
      console.log(name);
    }
  });
}
