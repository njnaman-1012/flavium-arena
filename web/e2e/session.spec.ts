import { expect, test, type Browser, type Page } from '@playwright/test';
import { fillLogin, logIn, logOut, steadyNetwork, storage } from './people';
import {
  changeLogin, changeRow, emailOf, PASSWORD, signInElsewhere, startWithPeople, stored,
} from './server';

// Logging in and out on a phone: one device per account, seven days without use, closed
// accounts, wrong passwords, and what stays on the phone afterwards.

test.use({ serviceWorkers: 'block' });
const prepare = async (page: Page) => {
  await steadyNetwork(page);
  await page.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
};
test.beforeEach(({ page }) => Promise.all([startWithPeople(), prepare(page)]));

const another = async (browser: Browser): Promise<Page> => {
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await prepare(page);
  return page;
};
const message = (page: Page, text: string | RegExp) =>
  expect(page.getByRole('dialog').filter({ hasText: text })).toBeVisible({ timeout: 15_000 });
const answer = (page: Page, name: string) =>
  page.getByRole('dialog').last().getByRole('button', { name, exact: true }).click();
const loggedOut = (page: Page) =>
  expect(page.getByText('Are you an organiser?')).toBeVisible({ timeout: 15_000 });
/** Says whether any of these is on the phone, in any form of storage. */
const keeps = async (page: Page, ...texts: string[]) => {
  const all = await storage(page);
  return texts.filter((text) => all.includes(text));
};
const PRIVATE = ['9000000001', 'IT Waiting', 'Captain Three', '@flavium.test', 'audit-1', '"SETTING"'];

/** Changes the venue of the running match without internet. */
async function editOffline(page: Page, venue: string): Promise<void> {
  await page.goto('/match/live/edit');
  await page.context().setOffline(true);
  await page.getByLabel('Venue').fill(venue);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`Venue: ${venue}`)).toBeVisible();
}
/** To a tab without loading the page again, which needs the server. */
async function toMore(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Back' }).click();
  await page.evaluate(() => { history.pushState({ inApp: true, id: 'test' }, '', '/more'); dispatchEvent(new PopStateEvent('popstate')); });
}

test('wrong email, wrong password and a blocked login look the same', async ({ page }) => {
  const texts: string[] = [];
  const attempt = async (email: string, password: string) => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'OK' }) });
    texts.push(await dialog.locator('p').innerText());
    await answer(page, 'OK');
  };
  await fillLogin(page, 'faculty', 'wrong');
  await answer(page, 'OK');
  await attempt(emailOf('faculty'), 'wrong again');
  await attempt('nobody@flavium.test', PASSWORD);
  await attempt('not an address', PASSWORD);
  await attempt('', '');
  await changeLogin('faculty', { disableUser: true });
  await attempt(emailOf('faculty'), PASSWORD);
  expect(new Set(texts)).toEqual(new Set(['Wrong email or password.']));

  // The emulator never slows anybody down; this is the answer of the real server.
  await page.route(/signInWithPassword/, (route) => route.fulfill({ status: 400,
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: { error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } } }));
  await attempt(emailOf('core'), PASSWORD);
  expect(texts.at(-1)).toBe('There were too many attempts. Wait a few minutes, then try again.');
  expect(await keeps(page, PASSWORD, ...PRIVATE)).toEqual([]);
});

test('the chosen role must be the real one, and the account must exist and be active', async ({ page }) => {
  await page.goto('/login');
  await page.getByText('Faculty Login').click();
  const attempt = async (who: string, text: string) => {
    await page.getByLabel('Email').fill(emailOf(who));
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await message(page, text);
    await answer(page, 'OK');
    expect(await keeps(page, PASSWORD, ...PRIVATE)).toEqual([]);
  };
  await attempt('core', 'This account is not registered as Faculty. Go back and choose the role you were given.');
  await startWithPeople(['faculty', 'stranger']);
  await attempt('stranger', 'This account is not registered as Faculty.');
  await changeRow('users', 'faculty', { active: 0 });
  await attempt('faculty', 'This account has been deactivated. Contact the Faculty in charge.');
});

test('the password is never stored, and a logout leaves only public data', async ({ page }) => {
  await logIn(page, 'faculty');
  await page.goto('/category/sevens/teams');
  await expect(page.getByText('IT Waiting')).toBeVisible();
  expect(await keeps(page, PASSWORD)).toEqual([]);
  expect(await keeps(page, ...PRIVATE), 'the search finds private things').toEqual(PRIVATE);
  await logOut(page);
  await loggedOut(page);
  expect(await keeps(page, PASSWORD, ...PRIVATE)).toEqual([]);
  await page.goto('/category/sevens/teams');
  await expect(page.getByText('CS Tigers')).toBeVisible();
  await expect(page.getByText('IT Waiting')).toBeHidden();
  await page.goto('/accounts');
  await expect(page.getByText('Only Faculty and Cores can manage accounts.')).toBeVisible();
  // The next person on the same phone sees their own things only.
  await logIn(page, 'cr');
  expect(await keeps(page, 'faculty@flavium.test', 'audit-1')).toEqual([]);
});

test('a logout with waiting changes warns, loses nothing and shows them to nobody', async ({ page }) => {
  test.setTimeout(80_000);
  await logIn(page, 'coach');
  await editOffline(page, 'Secret Ground');
  await toMore(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await answer(page, 'Log out');
  await message(page, '1 change has not reached the server yet.');
  await answer(page, 'Stay logged in');
  await expect(page.getByText('coach@flavium.test')).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await answer(page, 'Log out');
  await message(page, 'they stay locked on this phone');
  await answer(page, 'Log out');
  await loggedOut(page);
  expect(await keeps(page, 'Secret Ground', PASSWORD, ...PRIVATE)).toEqual([]);

  await page.context().setOffline(false);
  // Somebody else uses the phone in between: nothing of it is theirs, and nothing is sent.
  await logIn(page, 'core');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await stored('matches', 'live'))?.venue).toBe('');
  await logOut(page);
  await loggedOut(page);

  await logIn(page, 'coach');
  await message(page, '1 change from before you logged out is being sent now.');
  await expect.poll(async () => (await stored('matches', 'live'))?.venue).toBe('Secret Ground');
});

test('after a password reset the waiting changes need the earlier password', async ({ page }) => {
  test.setTimeout(80_000);
  await logIn(page, 'coach');
  await editOffline(page, 'Ground Seven');
  await toMore(page);
  await page.getByRole('button', { name: 'Log out' }).click();
  await answer(page, 'Log out');
  await message(page, '1 change has not reached');
  await answer(page, 'Log out');
  await loggedOut(page);
  await page.context().setOffline(false);
  const changed = `another-${Math.random()}`;
  await changeLogin('coach', { password: changed });
  await logIn(page, 'coach', changed);
  await message(page, 'Changes from before you logged out are still on this phone.');
  await page.getByLabel('Earlier password').fill('not this one');
  await answer(page, 'Send them');
  await message(page, 'This is not the password the changes were locked with.');
  await answer(page, 'OK');
  await page.getByLabel('Earlier password').fill(PASSWORD);
  await answer(page, 'Send them');
  await expect.poll(async () => (await stored('matches', 'live'))?.venue).toBe('Ground Seven');
});

test('one device per account: the second asks, and then the first is logged out', async ({ page, browser }) => {
  test.setTimeout(80_000);
  await logIn(page, 'coach');
  const second = await another(browser);
  await fillLogin(second, 'coach');
  await message(second, 'This account is signed in on another device.');
  expect(await keeps(second, ...PRIVATE)).toEqual([]);
  await answer(second, 'Cancel');
  await page.goto('/more');
  await expect(page.getByText('coach@flavium.test')).toBeVisible();

  await editOffline(page, 'From the first');
  await second.getByRole('button', { name: 'Log in' }).click();
  await message(second, 'This account is signed in on another device.');
  await answer(second, 'Sign out the other device');
  await expect(second.getByText('Logged in as Coach')).toBeVisible({ timeout: 20_000 });

  await page.context().setOffline(false);
  await message(page, 'You have been logged out because this account signed in on another device.');
  await message(page, '1 change had not reached the server yet. They are locked on this phone.');
  await expect.poll(() => keeps(page, 'From the first', ...PRIVATE)).toEqual([]);
  expect((await stored('matches', 'live'))?.venue, 'nothing was sent in the meantime').toBe('');

  // Back on the first phone: the change is still there.
  await answer(page, 'OK');
  await fillLogin(page, 'coach');
  await message(page, 'This account is signed in on another device.');
  await answer(page, 'Sign out the other device');
  await expect.poll(async () => (await stored('matches', 'live'))?.venue, { timeout: 20_000 }).toBe('From the first');
  await message(second, 'You have been logged out because this account signed in on another device.');
  await second.context().close();
});

test('an account that signed in elsewhere while this phone was closed', async ({ page }) => {
  await logIn(page, 'core');
  await page.goto('about:blank');
  await signInElsewhere('core');
  await page.goto('/');
  await message(page, 'You have been logged out because this account signed in on another device.');
  await expect.poll(() => keeps(page, ...PRIVATE)).toEqual([]);
});

test('seven days without use end the login, six days do not', async ({ page }) => {
  const DAY = 24 * 60 * 60 * 1000;
  const start = Date.now();
  await logIn(page, 'core');
  await page.clock.setFixedTime(start + 6 * DAY);
  await page.goto('/more');
  await expect(page.getByText('core@flavium.test')).toBeVisible();
  await page.waitForTimeout(500);
  await page.clock.setFixedTime(start + 12 * DAY);
  await page.goto('/more');
  await page.waitForTimeout(500);
  await expect(page.getByText('core@flavium.test')).toBeVisible();
  await page.clock.setFixedTime(start + 19 * DAY + 60_000);
  await page.goto('/');
  await message(page, 'Your session expired because it was not used for a long time. Log in again.');
  await loggedOut(page);
  await expect.poll(() => keeps(page, ...PRIVATE)).toEqual([]);
});

test('deactivated or removed by Faculty while logged in', async ({ page, browser }) => {
  await logIn(page, 'core');
  await changeRow('users', 'core', { active: 0 });
  await message(page, 'This account has been deactivated. Contact the Faculty in charge.');
  await expect.poll(() => keeps(page, ...PRIVATE)).toEqual([]);

  const faculty = await another(browser);
  await logIn(faculty, 'faculty');
  await answer(page, 'OK');
  await logIn(page, 'coach');
  await faculty.goto('/accounts');
  await faculty.locator('.cards li', { hasText: 'coach@flavium.test' }).click();
  await faculty.getByText('Remove account').click();
  await answer(faculty, 'Yes');
  await message(page, 'This account has been deactivated.');
  await loggedOut(page);
  await expect.poll(() => keeps(page, ...PRIVATE)).toEqual([]);
  await faculty.context().close();
});

for (const [name, change] of [['disabled', { disableUser: true }], ['deleted', 'delete']] as const) {
  test(`a login that Firebase has ${name} ends when the app is opened`, async ({ page }) => {
    await logIn(page, 'faculty');
    await changeLogin('faculty', change);
    await page.goto('/');
    await message(page, 'You have been logged out. Log in again to continue.');
    await expect.poll(() => keeps(page, ...PRIVATE)).toEqual([]);
  });
}

test('a Core who becomes an Asoo Core loses what only a Core may see', async ({ page }) => {
  await logIn(page, 'core');
  await page.goto('/more');
  await expect(page.getByText('Accounts and roles')).toBeVisible();
  await changeRow('users', 'core', { role: 'ASOO_CORE' });
  await expect(page.getByText('My assigned matches')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Accounts and roles')).toBeHidden();
  await expect.poll(() => keeps(page, 'coach@flavium.test')).toEqual([]);
});

test('changing the own password', async ({ page }) => {
  await logIn(page, 'faculty');
  await page.goto('/more');
  await page.getByRole('button', { name: 'Change my password' }).click();
  const next = `next-${Math.random()}`;
  const attempt = async (current: string, wanted: string, text: string) => {
    await page.getByLabel('Current password').fill(current);
    await page.getByLabel('New password').fill(wanted);
    await answer(page, 'Save');
    await message(page, text);
    await answer(page, 'OK');
  };
  await attempt(PASSWORD, 'short', 'Password must have at least 8 characters.');
  await attempt(PASSWORD, PASSWORD, 'The new password must be different.');
  await attempt('wrong', next, 'Your current password is not correct.');
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill(next);
  await answer(page, 'Save');
  await expect(page.getByText('Password changed', { exact: true })).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByText('PASSWORD_CHANGED: Faculty changed their own password')).toBeVisible();
  expect(await keeps(page, next, PASSWORD)).toEqual([]);
  await logOut(page);
  await loggedOut(page);
  await logIn(page, 'faculty', next);
});

test('a record changed elsewhere while it is being edited', async ({ page }) => {
  await logIn(page, 'faculty');
  await page.goto('/registration/team-cs');
  await page.getByLabel('Team captain or contact person').fill('Typed here');
  await changeRow('registrations', 'team-cs', { contact_name: 'Changed elsewhere' });
  await message(page, 'This record was just changed on another device. What you typed here is kept.');
  await answer(page, 'OK');
  await expect(page.getByLabel('Team captain or contact person')).toHaveValue('Typed here');
  await page.getByRole('button', { name: 'Save' }).click();
  await message(page, 'Save your version anyway? It replaces the other change.');
  await answer(page, 'Cancel');
  expect((await stored('registrations', 'team-cs'))?.contact_name).toBe('Changed elsewhere');
  await page.getByRole('button', { name: 'Save' }).click();
  await answer(page, 'Save mine');
  await expect.poll(async () => (await stored('registrations', 'team-cs'))?.contact_name).toBe('Typed here');
});

test('two phones change the same record without internet', async ({ page, browser }) => {
  test.setTimeout(80_000);
  const second = await another(browser);
  await logIn(page, 'coach');
  await logIn(second, 'core');
  await editOffline(page, 'Ground A');
  await editOffline(second, 'Ground B');
  await page.context().setOffline(false);
  await expect.poll(async () => (await stored('matches', 'live'))?.venue).toBe('Ground A');
  await second.context().setOffline(false);
  await message(second, 'Your unsent change to a match was replaced by a newer version from another device.');
  const venue = 'Ground A';
  await expect(page.getByText(`Venue: ${venue}`)).toBeVisible();
  await expect(second.getByText(`Venue: ${venue}`)).toBeVisible();
  await second.context().close();
});
