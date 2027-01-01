import { expect, test, type Page } from '@playwright/test';
import { logIn, steadyNetwork } from './people';
import { PEOPLE, startWithPeople, stored, type Person } from './server';

// What each role sees, what it is not offered, and what it is refused when it opens the address
// itself. What the server refuses is in tests/firestore.test.ts.

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await Promise.all([startWithPeople(), steadyNetwork(page)]);
  await page.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
});

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true }).or(page.getByRole('link', { name, exact: true }));
const save = (page: Page) => button(page, 'Save').click();
const answer = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name }).click();
const toast = (page: Page, text: string | RegExp) => expect(page.locator('.toast', { hasText: text })).toBeVisible();

/** The screens with something to manage, and the button that shows it. */
const PLACES: [path: string, button: string, people: string][] = [
  ['/branches', 'Add branch', 'faculty'],
  ['/branch/it', 'Register a team or participant', 'faculty core cr'],
  ['/branch/cs', 'Register a team or participant', 'faculty core'],
  ['/sports', 'Add sport', 'faculty core'],
  ['/sport/football', 'Add category', 'faculty core coach'],
  ['/sport/badminton', 'Add category', 'faculty core'],
  ['/category/sevens', 'Edit category settings', 'faculty core coach'],
  ['/category/sevens', 'Delete category', 'faculty core coach'],
  ['/category/singles', 'Edit category settings', 'faculty core'],
  ['/category/sevens/teams', 'Register a team', 'faculty core coach cr'],
  ['/category/singles/teams', 'Register a participant', 'faculty core cr'],
  ['/category/sevens/fixtures', 'Add fixture', 'faculty core coach'],
  ['/category/singles/fixtures', 'Add fixture', 'faculty core'],
  ['/fixtures', 'Add fixture', ''],
  ['/match/live', 'Edit fixture details', 'faculty core coach'],
  ['/match/live', 'Delete fixture', 'faculty core coach'],
  ['/match/next', 'Edit fixture details', 'faculty core'],
  ['/more', 'Manage sports', 'faculty core'],
  ['/more', 'Accounts and roles', 'faculty core'],
  ['/more', 'Administrative settings', 'faculty'],
  ['/more', 'My assigned matches', 'asoo'],
  ['/more', 'Change my password', 'faculty core asoo coach cr'],
  ['/more', 'Log out', 'faculty core asoo coach cr'],
  ['/more', 'Organiser login', 'visitor'],
];

/** Addresses that are only for some, and what the others are told. */
const REFUSED: [path: string, text: string, people: string][] = [
  ['/accounts', 'Only Faculty and Cores can manage accounts.', 'faculty core'],
  ['/settings', 'Only Faculty can open administrative settings.', 'faculty'],
  ['/branches/add', 'Only Faculty can manage branches.', 'faculty'],
  ['/branch/cs/edit', 'Only Faculty can manage branches.', 'faculty'],
  ['/sports/add', 'Only Faculty and Cores can add sports.', 'faculty core'],
  ['/sport/football/add', 'Only Faculty, Cores and the Coach of this sport can change categories.', 'faculty core coach'],
  ['/category/singles/edit', 'Only Faculty, Cores and the Coach of this sport can change categories.', 'faculty core'],
  ['/category/singles/register', 'You cannot change this registration.', 'faculty core cr'],
  ['/registration/team-cs', 'You cannot change this registration.', 'faculty core coach'],
  ['/registration/waiting', 'You cannot change this registration.', 'faculty core coach cr'],
  ['/category/sevens/fixtures/add', 'You cannot change this fixture.', 'faculty core coach'],
  ['/match/next/edit', 'You cannot change this fixture.', 'faculty core'],
];

for (const who of ['visitor', ...Object.keys(PEOPLE)]) {
  test(`${who}: what is offered and what is refused`, async ({ page }) => {
    test.setTimeout(90_000);
    if (who === 'visitor') {
      await page.goto('/');
      await expect(page.locator('.tiles li').first()).toBeVisible();
    } else {
      await logIn(page, who as Person);
    }
    for (const [path, name, people] of PLACES) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(button(page, name), `${path}: ${name}`).toBeVisible({ visible: people.split(' ').includes(who) });
    }
    for (const [path, text, people] of REFUSED) {
      await page.goto(path);
      if (people.split(' ').includes(who)) {
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.locator('.toast'), path).toHaveCount(0);
        expect(new URL(page.url()).pathname).toBe(path);
      } else {
        // A visitor's phone has never heard of a registration that waits.
        const missing = path === '/registration/waiting' && ['visitor'].includes(who);
        await (missing ? expect(page.getByText('Nothing to show')).toBeVisible() : toast(page, text));
      }
    }
  });
}

test('who sees phone numbers, statuses and scorers', async ({ page }) => {
  await logIn(page, 'asoo');
  await page.goto('/category/sevens/teams');
  await expect(page.locator('.badge', { hasText: 'PENDING' })).toBeVisible();
  await page.getByText('CS Tigers').click();
  await expect(page.getByRole('dialog')).toContainText('Status: APPROVED');
  await expect(page.getByRole('dialog')).toContainText('Phone: 9000000001');
  await page.goto('/match/live');
  await expect(page.getByText('Scorer: Asoo')).toBeVisible();
  await page.goto('/matches');
  await expect(page.locator('.cards li')).toHaveCount(3);
  await page.goto('/matches/mine');
  await expect(page.getByText('Assigned to me')).toBeVisible();
  await expect(page.locator('.cards li')).toHaveCount(1);
});

test('faculty: branches', async ({ page }) => {
  await logIn(page, 'faculty');
  await page.goto('/branches');
  await button(page, 'Add branch').click();
  await button(page, 'Save changes').click();
  await expect(page.getByRole('dialog')).toContainText('Branch name is required.');
  await answer(page, 'OK');
  await page.getByLabel('Branch name').fill('Civil <b>Engineering</b>');
  await page.getByLabel('Short code').fill('ce');
  await button(page, 'Save changes').click();
  await toast(page, 'Branch added');
  await expect(page.getByText('Civil <b>Engineering</b>')).toBeVisible();

  await button(page, 'Edit Computer Science').click();
  await button(page, 'Remove branch').click();
  await expect(page.getByRole('dialog')).toContainText('Remove Computer Science?');
  await answer(page, 'Cancel');
  await button(page, 'Remove branch').click();
  await answer(page, 'Remove branch');
  await toast(page, 'Branch removed');
  await expect(page.getByText('Removed', { exact: true })).toBeVisible();
  await expect.poll(async () => (await stored('branches', 'cs'))?.active).toBe(0);
  await button(page, 'Edit Computer Science').click();
  await button(page, 'Restore branch').click();
  await toast(page, 'Branch restored');
  await expect.poll(async () => (await stored('branches', 'cs'))?.active).toBe(1);
});

test('core: a sport from the catalogue, its category and the long press', async ({ page }) => {
  await logIn(page, 'core');
  await page.goto('/sports');
  await button(page, 'Add sport').click();
  await page.getByPlaceholder('Search the catalogue').fill('chess');
  await page.getByText('Chess', { exact: true }).click();
  await answer(page, 'Add Chess');
  await toast(page, 'Sport added. Now add its categories.');
  await expect(page.getByRole('heading', { name: 'Chess' })).toBeVisible();

  await button(page, 'Add category').click();
  await save(page);
  await expect(page.getByRole('dialog')).toContainText('Category name is required.');
  await answer(page, 'OK');
  const start = page.getByLabel('Start from');
  await start.selectOption({ index: 1 });
  const preset = await start.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]!.text);
  await expect(page.getByLabel('Category name')).toHaveValue(preset);
  await page.getByLabel('Category name').fill('Rapid for all');
  await start.selectOption({ index: 2 });
  await expect(page.getByLabel('Category name'), 'what was typed stays').toHaveValue('Rapid for all');
  await page.getByLabel('Registration deadline').fill('2027-02-28');
  await save(page);
  await toast(page, 'Category saved');
  await expect(page.getByText('Register by 2027-02-28')).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click(); // the catalogue was replaced
  await expect(page.getByRole('heading', { name: 'Sports' })).toBeVisible();
  const card = page.getByRole('link', { name: /Athletics/ });
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 30);
  await page.mouse.down();
  await expect(page.getByRole('dialog').getByText('Rename or describe')).toBeVisible();
  await page.mouse.up();
  await expect(page, 'the card itself was not opened').toHaveURL(/sports$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await answer(page, 'Yes');
  await expect(page.getByRole('dialog')).toContainText('This sport still has categories.');
});

test('a branch CR registers, a coach approves, and the CR may then change no more than the logo', async ({ page, browser }) => {
  await logIn(page, 'cr');
  await page.goto('/branch/it');
  await button(page, 'Register a team or participant').click();
  await page.getByRole('dialog').getByText("Football: Men's 7-a-side").click();
  await expect(page.getByLabel('Branch', { exact: true })).toBeDisabled();
  await page.getByLabel('Academic year').selectOption('4');
  await page.getByLabel('Team captain or contact person').fill('Invented Captain');
  await page.getByLabel(/Contact phone/).fill('9000000077');
  await page.getByLabel(/Team members/).fill('A1, B1\nC1');
  await save(page);
  await expect(page.getByRole('dialog')).toContainText('This category needs 7 to 10 players per team. You listed 3.');
  await answer(page, 'OK');
  await expect(page.getByLabel(/Team members/), 'nothing typed is lost').toHaveValue('A1, B1\nC1');
  await page.getByLabel(/Team members/).fill('A1, B1, C1, D1, E1, F1, G1');
  await save(page);
  await toast(page, 'Registration saved');
  await page.goto('/category/sevens/teams');
  const team = page.getByRole('link', { name: /Year 4/ });
  await expect(team).toContainText('PENDING');

  const other = await browser.newContext({ serviceWorkers: 'block' });
  const coach = await other.newPage();
  await steadyNetwork(coach);
  await coach.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
  await logIn(coach, 'coach');
  await coach.goto('/category/sevens/teams');
  await coach.getByRole('link', { name: /Year 4/ }).click();
  await expect(coach.getByLabel(/Contact phone/)).toHaveValue('9000000077');
  await button(coach, 'Approve').click();
  await toast(coach, 'Registration approved');
  await expect(button(coach, 'Approve')).toBeHidden();

  await expect(team, 'arrives without reloading').toContainText('APPROVED');
  await team.click();
  await expect(page.getByText('only its logo can be changed here')).toBeVisible();
  await expect(page.getByLabel('Team captain or contact person')).toBeDisabled();
  await expect(button(page, 'Save')).toBeHidden();
  await expect(button(page, 'Delete registration')).toBeHidden();
  await expect(button(page, 'Approve')).toBeHidden();
  await page.getByRole('button', { name: 'Choose a picture' }).click();
  await expect(page.getByRole('dialog')).toContainText('Logos are not in the web app yet.');
  await other.close();
});

test('coach: a fixture from adding to deleting', async ({ page }) => {
  await logIn(page, 'coach');
  await page.goto('/category/sevens/fixtures');
  await button(page, 'Add fixture').click();
  await page.getByLabel('Second team or participant').selectOption({ label: 'CS Tigers' });
  await page.getByLabel('Round or stage').fill('Semi-final');
  await save(page);
  await expect(page.getByRole('dialog')).toContainText('A team cannot play against itself.');
  await answer(page, 'OK');
  await page.getByLabel('Second team or participant').selectOption({ label: 'IT Lions' });
  await page.getByRole('button', { name: 'Date: TBD' }).click();
  await page.getByLabel('Asoo Core assigned to this match').selectOption({ label: 'Asoo' });
  await save(page);
  await toast(page, 'Fixture saved');
  await page.getByText(/Semi-final/).click();
  await expect(page.getByText('When: TBD')).toBeVisible();
  await expect(page.getByText('Scorer: Asoo')).toBeVisible();
  await button(page, 'Edit fixture details').click();
  await page.getByLabel('Date', { exact: true }).fill('2027-02-03');
  await page.getByLabel('Time', { exact: true }).fill('09:30');
  await page.getByLabel('Venue').fill('Main ground');
  await save(page);
  await expect(page.getByText('When: 2027-02-03 09:30')).toBeVisible();
  const id = new URL(page.url()).pathname.split('/')[2]!;
  await expect.poll(async () => (await stored('matches', id))?.venue).toBe('Main ground');
  await button(page, 'Delete fixture').click();
  await answer(page, 'Yes');
  await toast(page, 'Fixture deleted');
  await expect(page.getByText(/Semi-final/)).toBeHidden();

  await page.goto('/match/done');
  await button(page, 'Delete fixture').click();
  await answer(page, 'Yes');
  await expect(page.getByRole('dialog')).toContainText('This result is official, so the fixture cannot be deleted.');
});

test('faculty: accounts, online logins, sports of a coach and switches', async ({ page, browser }) => {
  await logIn(page, 'faculty');
  await page.goto('/accounts');
  await button(page, 'Add account').click();
  const form = page.getByRole('dialog').first();
  await form.getByLabel('Full name').fill('New Coach');
  await form.getByLabel('Email').fill('coach2@flavium.test');
  await form.getByLabel('Password').fill('weak');
  await form.getByLabel('Role').selectOption('COACH');
  await form.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'OK' }).click();
  await expect(form.getByLabel('Full name'), 'the form is still there').toHaveValue('New Coach');
  const password = `made-up-${Math.random()}`;
  await form.getByLabel('Password').fill(password);
  await form.getByRole('button', { name: 'Save' }).click();
  await toast(page, 'Online login created');
  await page.getByRole('dialog').getByLabel('Badminton').check();
  await answer(page, 'Save');
  await expect(page.getByText('coach2@flavium.test\nSports: Badminton')).toBeVisible();

  const other = await browser.newContext({ serviceWorkers: 'block' });
  const coach = await other.newPage();
  await steadyNetwork(coach);
  await coach.addInitScript(() => localStorage.setItem('welcome-seen', '1'));
  await coach.goto('/login');
  await coach.getByText('Coach Login').click();
  await coach.getByLabel('Email').fill('coach2@flavium.test');
  await coach.getByLabel('Password').fill(password);
  await coach.getByRole('button', { name: 'Log in' }).click();
  await expect(coach.getByText('You are the Coach for Badminton.')).toBeVisible({ timeout: 20_000 });
  await other.close();

  await page.getByText('CR of IT').click();
  await page.getByRole('dialog').getByText('Send a password-reset email').click();
  await expect(page.getByRole('dialog')).toContainText('A password-reset email was sent to cr@flavium.test.');
  await answer(page, 'OK');
  await page.getByText('CR of IT').click();
  await page.getByRole('dialog').getByText('Deactivate').click();
  await answer(page, 'Yes');
  await expect(page.getByText('Deactivated')).toBeVisible();
  await expect.poll(async () => (await stored('users', 'cr'))?.active).toBe(0);

  await page.goto('/settings');
  await page.getByRole('switch', { name: 'Cores may finalise results' }).click();
  await expect(page.getByText('SETTING_CHANGED: core_can_finalise switched off')).toBeVisible();
  await expect(page.getByText('ACCOUNT_CREATED: Coach account created: New Coach')).toBeVisible();
});

test('core: only the accounts a core may manage', async ({ page }) => {
  await logIn(page, 'core');
  await page.goto('/accounts');
  await expect(page.locator('.cards li')).toHaveCount(3);
  await page.locator('.cards li', { hasText: 'core@flavium.test' }).click();
  await expect(page.getByRole('dialog')).toContainText('You can see this account but you are not allowed to change it.');
  await answer(page, 'OK');
  await button(page, 'Add account').click();
  await expect(page.getByLabel('Role').locator('option')).toHaveText(['Asoo Core', 'Branch CR']);
});
