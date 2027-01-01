import { expect, test, type Page } from '@playwright/test';
import * as android from './androidPhone';
import { fillLogin, logIn, steadyNetwork } from './people';
import { emailOf, PASSWORD, startWithPeople, stored } from './server';

// The real Android app and the web app side by side, with one festival. Runs only when asked:
//   EMULATED_PROJECT=flavium-arena npx playwright test e2e/android-sync.spec.ts
// (what it needs is at the top of androidPhone.ts). The debug build of Android asks the
// emulators for the project "flavium-arena". The web app gets that name here, while it is
// loaded; its content policy still allows no other address than this computer.

const PROJECT = 'flavium-arena';
test.skip(process.env.EMULATED_PROJECT !== PROJECT, 'needs the Android emulator');
test.use({ serviceWorkers: 'block' });
test.setTimeout(170_000);

test.beforeEach(async ({ page }) => {
  await Promise.all([startWithPeople(), steadyNetwork(page)]);
  await page.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('demo-flavium', PROJECT) });
  });
  await android.fresh();
});
test.afterAll(() => {
  android.online(true);
  android.shell('wm size reset; wm density reset');
});

const venue = async () => (await stored('matches', 'live'))?.venue;
const webVenue = async (page: Page, name: string) => {
  await page.getByLabel('Venue').fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`Venue: ${name}`)).toBeVisible();
};
const androidVenue = async (name: string) => {
  await android.tap('btnEditFixture');
  await android.type('etVenue', name);
  await android.back();
  await android.tap('btnSaveFixture');
  await android.see(new RegExp(`Venue: ${name}`));
};
const openMatch = async () => {
  await android.tap('Home');
  await android.tap(/IT Lions.*CS Tigers/s);
  await android.see('btnEditFixture');
};

test('changes go both ways while both are open', async ({ page }) => {
  await android.logIn('Coach Login', emailOf('coach'), PASSWORD);
  await logIn(page, 'faculty');
  await openMatch();
  await page.goto('/match/live/edit');
  await webVenue(page, 'Web Ground');
  await android.see(/Venue: Web Ground/);
  await androidVenue('Android Ground');
  await expect(page.getByText('Venue: Android Ground')).toBeVisible({ timeout: 20_000 });

  // A new fixture and its removal; an approval; a category that is changed.
  await page.goto('/category/sevens/fixtures/add');
  await page.getByLabel('Second team or participant').selectOption({ label: 'IT Lions' });
  await page.getByLabel('First team or participant').selectOption({ label: 'CS Tigers' });
  await page.getByLabel('Round or stage').fill('Made on the web');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Made on the web/)).toBeVisible();
  await android.back();
  await android.tap('Matches');
  await android.tap(/Made on the web/);
  await android.tap('btnDeleteFixture');
  await android.tap('btnDialogPositive');
  await expect(page.getByText(/Made on the web/)).toBeHidden({ timeout: 20_000 });

  await android.tap('Discover');
  await android.tap('Football');
  await android.tap("Men's 7-a-side");
  await android.tap(/^(Registered teams|Teams|Registrations)/);
  await android.see('PENDING');
  await page.goto('/registration/waiting');
  await page.getByRole('button', { name: 'Approve' }).click();
  await android.gone('PENDING');
});

test('the same record changed on both without internet', async ({ page }) => {
  await android.logIn('Coach Login', emailOf('coach'), PASSWORD);
  await logIn(page, 'faculty');
  await openMatch();
  const offline = async (on: string, web: string) => {
    await page.goto('/match/live/edit');
    await page.context().setOffline(true);
    // A connection that is open survives the unplugging, so the app starts again without one.
    const before = await venue();
    android.online(false);
    android.start();
    await openMatch();
    await webVenue(page, web);
    await androidVenue(on);
    await android.wait(3000);
    expect(await venue(), 'neither of them has sent anything').toBe(before);
  };

  await offline('Android one', 'Web one');
  android.online(true);
  await expect.poll(venue, { timeout: 60_000 }).toBe('Android one');
  await page.context().setOffline(false);
  await expect(page.getByRole('dialog')).toContainText('Your unsent change to a match was replaced by a newer version from another device.', { timeout: 20_000 });
  await expect(page.getByText('Venue: Android one')).toBeVisible();

  await offline('Android two', 'Web two');
  await page.context().setOffline(false);
  await expect.poll(venue, { timeout: 20_000 }).toBe('Web two');
  android.online(true);
  await android.see(/Your unsent change to a match was replaced by a newer version from another device/, 60);
  await android.tap('btnDialogPositive');
  await android.see(/Venue: Web two/);
  expect(await venue()).toBe('Web two');
});

test('one device per account, across Android and the web', async ({ page }) => {
  await android.logIn('Coach Login', emailOf('coach'), PASSWORD);
  await android.see('Home');
  await expect.poll(async () => (await stored('users', 'coach'))?.active).toBe(1);
  await fillLogin(page, 'coach');
  await expect(page.getByRole('dialog')).toContainText('This account is signed in on another device.', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Sign out the other device' }).click();
  await expect(page.getByText('Logged in as Coach')).toBeVisible({ timeout: 20_000 });
  await android.see(/You have been logged out because this account signed in on another device/);
  await android.tap('btnDialogPositive');

  await android.start();
  await android.logIn('Coach Login', emailOf('coach'), PASSWORD);
  await android.see(/This account is signed in on another device/);
  await android.tap('btnDialogPositive');
  await expect(page.getByRole('dialog')).toContainText('You have been logged out because this account signed in on another device.', { timeout: 25_000 });
});
