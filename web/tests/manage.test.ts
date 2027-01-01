import { beforeEach, describe, expect, test, vi } from 'vitest';
import { LocalDb } from '../src/data/localDb';
import type { Row, TableName } from '../src/data/schema';
import * as accounts from '../src/manage/accounts';
import * as categories from '../src/manage/categories';
import { today } from '../src/manage/common';
import * as festival from '../src/manage/festival';
import * as fixtures from '../src/manage/fixtures';
import * as registrations from '../src/manage/registrations';
import { Problem } from '../src/model/access';
import { festivalOf } from '../src/model/festival';
import { RuleSet } from '../src/model/rules';
import { templateOf, TEMPLATES } from '../src/model/templates';
import { addFestival } from './festival';

// The rules of the stores of the Android app, and their exact words.

let db: LocalDb;
beforeEach(() => {
  db = new LocalDb();
  addFestival(db);
  for (const name of ['core_can_finalise', 'core_can_appoint_captains']) {
    if (!db.get('settings', name)) {
      db.insert('settings', { name, value: 1 });
    }
  }
  db.setCapturing(true);
});

/** The refusal, and the proof that nothing changed. */
function no(work: () => unknown): string {
  const before = db.version();
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(Problem);
    expect(db.version(), 'nothing changed').toBe(before);
    return (error as Error).message;
  }
  throw new Error('It was not refused.');
}
const denied = (role: string, action: string) =>
  `Permission denied: A ${role} is not allowed to ${action}.`;
const log = () => festivalOf(db).log().map((l) => `${l.who} ${l.action}: ${l.detail}`);
const last = () => db.all('admin_audit').at(-1) as Row;
const row = (table: TableName, id: string) => db.get(table, id)!;

describe('accounts', () => {
  const form = (more: Partial<accounts.AccountForm> = {}) =>
    ({ name: 'New Person', email: 'new@flavium.test', role: 'ASOO_CORE', branchId: null, ...more });
  const PASSWORD = 'invented 1';

  test('who sees which accounts', () => {
    const seen = (by: string) => accounts.visibleAccounts(db, by).map((a) => a.id).sort();
    expect(seen('faculty')).toEqual(['asoo', 'coach', 'core', 'cr', 'faculty']);
    expect(seen('core')).toEqual(['asoo', 'core', 'cr']);
    festival.setSetting(db, 'faculty', 'core_can_appoint_captains', false);
    expect(seen('core')).toEqual(['asoo', 'core']);
    for (const [by, role] of [['asoo', 'A Asoo Core'], ['coach', 'A Coach'], ['cr', 'A Branch CR'],
      [null, 'A public visitor']] as const) {
      expect(no(() => accounts.visibleAccounts(db, by)))
        .toBe(`Permission denied: ${role} is not allowed to view accounts.`);
    }
  });

  test('faculty adds every role; the log says so and never holds the password', () => {
    for (const role of ['FACULTY', 'CORE', 'COACH', 'ASOO_CORE']) {
      accounts.createAccount(db, 'faculty', form({ role, email: `${role}@x` }), PASSWORD);
    }
    accounts.createAccount(db, 'faculty', form({ role: 'CAPTAIN', branchId: 'cs', email: 'cr2@x' }), PASSWORD);
    expect(db.count('users')).toBe(10);
    expect(last()).toMatchObject({ actor_id: 'faculty', actor_name: 'Faculty',
      action: 'ACCOUNT_CREATED', detail: 'Branch CR account created: New Person' });
    expect(JSON.stringify([db.all('users'), db.all('admin_audit')])).not.toContain(PASSWORD);
  });

  test('a core adds only what a core may', () => {
    const add = (role: string, branchId: string | null = null) =>
      accounts.createAccount(db, 'core', form({ role, branchId }), PASSWORD);
    expect(no(() => add('FACULTY'))).toBe(denied('Core', 'create Faculty accounts'));
    expect(no(() => add('CORE'))).toBe(denied('Core', 'create Core accounts'));
    expect(no(() => add('COACH'))).toBe(denied('Core', 'create Coach accounts'));
    festival.setSetting(db, 'faculty', 'core_can_appoint_captains', false);
    expect(no(() => add('CAPTAIN', 'cs'))).toBe(denied('Core', 'create Branch CR accounts'));
    add('ASOO_CORE');
    expect(no(() => accounts.updateAccount(db, 'core', 'core', form({ role: 'FACULTY' }))))
      .toBe(denied('Core', 'edit Core accounts'));
    expect(no(() => accounts.updateAccount(db, 'core', 'asoo', form({ role: 'FACULTY' }))))
      .toBe(denied('Core', 'give someone the Faculty role'));
  });

  test('what is wrong with the form', () => {
    const add = (more: Partial<accounts.AccountForm>, password = PASSWORD) =>
      no(() => accounts.createAccount(db, 'faculty', form(more), password));
    expect(add({ role: 'VIEWER' })).toBe('Choose a valid role.');
    expect(add({ name: ' ' })).toBe('Name is required.');
    expect(add({ email: 'nobody' })).toBe('Enter a valid email address.');
    expect(add({ email: 'a b@c' })).toBe('Enter a valid email address.');
    expect(add({}, 'short 1')).toBe('Password must have at least 8 characters.');
    expect(add({}, 'only letters')).toBe('Password must contain at least one letter and one number.');
    expect(add({}, '1234567890')).toBe('Password must contain at least one letter and one number.');
    expect(add({ email: 'CORE@flavium.test' })).toBe('An account with this email already exists.');
    expect(add({ role: 'CAPTAIN' })).toBe('Choose the branch this Branch CR manages.');
    expect(add({ role: 'CAPTAIN', branchId: 'gone' })).toBe('Choose an active branch.');
    expect(add({ role: 'CAPTAIN', branchId: 'it' })).toBe('This branch already has an active Branch '
      + 'CR. Deactivate or reassign that Branch CR first.');
  });

  test('a change of role is careful', () => {
    const change = (id: string, more: Partial<accounts.AccountForm>, by = 'faculty') =>
      accounts.updateAccount(db, by, id, form({ email: `${id}@x`, ...more }));
    expect(no(() => change('gone', {}))).toBe('This account no longer exists.');
    expect(no(() => change('faculty', { role: 'CORE' }))).toBe('You cannot change your own role.');
    expect(no(() => change('core', { role: 'CORE', email: 'asoo@flavium.test' })))
      .toBe('Another account already uses this email.');
    expect(no(() => change('asoo', { role: 'CORE' }))).toBe('Asoo is still assigned to matches that '
      + 'are not final. Reassign those matches first.');
    change('coach', { role: 'CORE' });
    expect(db.count('coach_sports'), 'the sports go with the role').toBe(0);
    expect(last().detail).toBe('New Person: Coach changed to Core');
    change('faculty', { role: 'FACULTY', name: 'F' });
    expect(last().detail).toBe('F: Faculty details edited');
  });

  test('deactivating, reactivating and removing', () => {
    const active = (id: string, on: boolean, by = 'faculty') => accounts.setAccountActive(db, by, id, on);
    expect(no(() => active('faculty', false))).toBe('You cannot deactivate your own account.');
    expect(no(() => active('faculty', false, 'core'))).toBe(denied('Core', 'deactivate a Faculty'));
    expect(no(() => active('asoo', false))).toContain('is still assigned to matches');
    active('cr', false);
    expect(last().detail).toBe('Branch CR CR of IT');
    accounts.createAccount(db, 'faculty', form({ role: 'CAPTAIN', branchId: 'it' }), PASSWORD);
    expect(no(() => active('cr', true))).toContain('already has an active Branch CR');
    expect(no(() => accounts.removeAccount(db, 'faculty', 'faculty'))).toBe('You cannot remove your own account.');
    expect(no(() => accounts.removeAccount(db, 'faculty', 'core'))).toBe('Core appears in match '
      + 'records, so the account cannot be removed. Deactivate it instead.');
    accounts.removeAccount(db, 'faculty', 'coach');
    expect([db.get('users', 'coach'), db.count('coach_sports')]).toEqual([undefined, 0]);
    expect(last()).toMatchObject({ action: 'ACCOUNT_REMOVED', detail: 'Coach Coach' });
  });

  test('the only faculty stays', () => {
    db.insert('users', { id: 'f2', name: 'Second', email: 'f2@x', role: 'FACULTY' });
    accounts.setAccountActive(db, 'f2', 'faculty', false);
    db.update('users', 'faculty', { active: 1 });
    db.update('users', 'f2', { active: 0 });
    expect(no(() => accounts.removeAccount(db, 'f2', 'faculty'))).toContain('public visitor');
    db.update('users', 'f2', { active: 1 });
    db.update('users', 'faculty', { active: 0 });
    accounts.removeAccount(db, 'f2', 'faculty');
  });

  test('the sports of a coach', () => {
    const assign = (id: string, sports: string[], by = 'faculty') =>
      accounts.setCoachSports(db, by, id, sports);
    expect(no(() => assign('coach', [], 'core'))).toBe(denied('Core', 'assign sports to a Coach'));
    expect(no(() => assign('core', []))).toBe('Core is not a Coach.');
    expect(no(() => assign('coach', ['gone']))).toBe('One of the chosen sports no longer exists.');
    const waiting = db.pendingCount();
    assign('coach', ['football', 'badminton']);
    expect(db.pendingCount() - waiting, 'one new sport and the log').toBe(2);
    expect(last().detail).toBe('Coach Coach now looks after: Football, Badminton');
    assign('coach', []);
    expect(festivalOf(db).account('coach')).toMatchObject({ sportIds: [], sportNames: '' });
    expect(last().detail).toBe('Coach Coach now looks after: no sports');
  });
});

describe('branches, sports and switches', () => {
  test('only faculty manages branches', () => {
    for (const by of ['core', 'asoo', 'coach', 'cr']) {
      expect(no(() => festival.saveBranch(db, by, null, { name: 'X', code: 'X' }))).toContain('add or edit branches');
      expect(no(() => festival.setBranchActive(db, by, 'it', false))).toContain('deactivate branches');
    }
  });

  test('adding, renaming, removing and restoring', () => {
    const save = (id: string | null, name: string, code: string) =>
      festival.saveBranch(db, 'faculty', id, { name, code });
    expect(no(() => save(null, ' ', 'X'))).toBe('Branch name is required.');
    for (const code of ['', 'NINECHARS']) {
      expect(no(() => save(null, 'X', code)))
        .toBe('Give the branch a short code of 1 to 8 characters, for example CE.');
    }
    expect(no(() => save(null, 'computer science', 'X'))).toBe('A branch named "computer science" already exists.');
    expect(no(() => save('gone', 'X', 'X'))).toBe('This branch no longer exists.');
    expect(row('branches', save(null, ' Civil ', 'ci'))).toMatchObject({ name: 'Civil', code: 'CI', active: 1 });
    expect(last().detail).toBe('Civil (CI)');

    save('cs', 'Computer Science 3rd Year', 'CS');
    expect(row('registrations', 'team-cs').name, 'the year is not said twice').toBe('Computer Science 3rd Year');
    expect(row('registrations', 'player-cs').name, 'a person keeps the name').toBe('Player Two');
    save('it', 'IT', 'IT');
    expect(row('registrations', 'team-it').name).toBe('IT — Year 2');

    expect(no(() => festival.setBranchActive(db, 'faculty', 'it', false))).toBe('This branch still has '
      + 'an active Branch CR. Deactivate or reassign the Branch CR first.');
    festival.setBranchActive(db, 'faculty', 'cs', false);
    expect([row('branches', 'cs').active, db.count('registrations')]).toEqual([0, 6]);
    festival.setBranchActive(db, 'faculty', 'cs', true);
    expect(log().slice(0, 2)).toEqual(['Faculty BRANCH_REACTIVATED: Computer Science 3rd Year',
      'Faculty BRANCH_DEACTIVATED: Computer Science 3rd Year']);
  });

  test('sports', () => {
    for (const by of ['asoo', 'coach', 'cr']) {
      expect(no(() => festival.addSport(db, by, 'chess'))).toContain('add sports');
      expect(no(() => festival.saveSport(db, by, 'football', { name: 'X', description: '' }))).toContain('add or edit sports');
      expect(no(() => festival.deleteSport(db, by, 'football'))).toContain('delete sports');
    }
    expect(row('sports', festival.addSport(db, 'core', 'chess')))
      .toMatchObject({ name: 'Chess', template_key: 'chess', description: templateOf('chess').description });
    expect(no(() => festival.addSport(db, 'core', 'chess')))
      .toBe('Chess has already been added. Open it to add more categories.');
    expect(no(() => festival.addSport(db, 'core', 'nothing'))).toBe('This sport is not in the catalogue.');
    expect(no(() => festival.addSport(db, 'core', 'custom'))).toBe('Sport name is required.');
    const own = festival.addSport(db, 'core', 'custom', { name: ' Gilli ', description: '' });
    expect(no(() => festival.saveSport(db, 'core', own, { name: 'CHESS', description: '' })))
      .toBe('A sport named "CHESS" already exists.');
    expect(no(() => festival.saveSport(db, 'core', 'gone', { name: 'X', description: '' }))).toBe('This sport no longer exists.');
    festival.saveSport(db, 'core', own, { name: 'Gilli Danda', description: 'Outside' });
    expect(row('sports', own)).toMatchObject({ name: 'Gilli Danda', description: 'Outside' });
    expect(no(() => festival.deleteSport(db, 'core', 'football')))
      .toBe('This sport still has categories. Delete its categories first.');
    festival.deleteSport(db, 'core', own);
    expect(db.get('sports', own)).toBeUndefined();
  });

  test('switches', () => {
    expect(no(() => festival.setSetting(db, 'core', 'core_can_finalise', true)))
      .toBe(denied('Core', 'change administrative settings'));
    expect(no(() => festival.setSetting(db, 'faculty', 'x', true))).toBe('Unknown setting.');
    festival.setSetting(db, 'faculty', 'core_can_finalise', false);
    expect(festivalOf(db).setting('core_can_finalise')).toBe(false);
    expect(last()).toMatchObject({ action: 'SETTING_CHANGED', detail: 'core_can_finalise switched off' });
  });
});

describe('categories', () => {
  const rules = (sport: string, values: Record<string, string> = {}) =>
    templateOf(sport).defaults().with(Object.entries(values));
  const save = (by: string, place: { sport: string } | { id: string }, form: Partial<categories.CategoryForm>) =>
    categories.saveCategory(db, by, place,
      { name: 'New', deadline: '', rules: rules('football'), ...form });
  const inFootball = { sport: 'football' };

  test('faculty, core and the coach of the sport; nobody else', () => {
    save('core', inFootball, {});
    save('coach', inFootball, { name: 'By the coach' });
    expect(no(() => save('coach', { sport: 'badminton' }, {}))).toBe(denied('Coach', 'add or edit categories'));
    expect(no(() => categories.deleteCategory(db, 'coach', 'singles'))).toBe(denied('Coach', 'delete categories'));
    for (const by of ['asoo', 'cr']) {
      expect(no(() => save(by, inFootball, {}))).toContain('add or edit categories');
      expect(no(() => save(by, { id: 'sevens' }, {}))).toContain('add or edit categories');
    }
  });

  test('the classic columns follow from the rules, for every sport and preset', () => {
    for (const t of TEMPLATES.filter((x) => x.key !== 'custom')) {
      const sport = db.all('sports').find((s) => s.template_key === t.key)?.id as string
        ?? festival.addSport(db, 'core', t.key);
      for (const preset of [{ name: 'Defaults', values: {} }, ...t.presets]) {
        const answers = t.defaults().with(Object.entries(preset.values));
        const c = row('categories', save('core', { sport }, { name: `P ${preset.name}`, rules: answers }));
        const text = `${t.key} ${preset.name}`;
        expect(c.type, text).toBe(answers.isIndividual() ? 'INDIVIDUAL' : 'TEAM');
        expect(c.rules, text).toBe(answers.toText());
        expect(Number(c.max_size), text).toBeGreaterThanOrEqual(Number(c.min_size));
      }
    }
    expect(row('categories', save('core', inFootball, { name: 'Cup', rules: rules('football',
      { format: 'Knockout', team_min: '5', team_max: '8', pts_win: '2' }) }))).toMatchObject({
      format: 'KNOCKOUT', min_size: 5, max_size: 8, pts_win: 2, engine: 'SCORE' });
    expect(row('categories', save('core', { sport: 'athletics' }, { name: 'Javelin',
      rules: rules('athletics', { event_kind: 'Throw' }) })).engine).toBe('MEASURED');
  });

  test('what is wrong with the form', () => {
    const wrong = (form: Partial<categories.CategoryForm>, place: { sport: string } | { id: string } = inFootball) =>
      no(() => save('core', place, form));
    const football = (values: Record<string, string>) => wrong({ rules: rules('football', values) });
    const label = (key: string) => templateOf('football').fields.find((f) => f.key === key)!.label;
    expect(wrong({ name: '' })).toBe('Category name is required.');
    expect(wrong({ name: "men's 7-A-SIDE" })).toBe('This sport already has a category named "men\'s 7-A-SIDE".');
    expect(wrong({ deadline: '2027-02-30' })).toBe('The registration deadline must be a valid date.');
    expect(football({ team_min: '9', team_max: '5' })).toBe('Team size limits must be at least 1, and '
      + 'the maximum cannot be smaller than the minimum.');
    expect(football({ pts_win: 'two' })).toBe(`"${label('pts_win')}" must be a whole number.`);
    expect(football({ teams_per_branch: '11' }))
      .toBe('"Teams one branch may enter per year" must be between 1 and 10.');
    expect(football({ format: 'Swiss' })).toBe(`Choose one of the options for "${label('format')}".`);
    expect(wrong({ rules: rules('badminton', { sets_best_of: '2' }) }, { sport: 'badminton' }))
      .toBe('"Best of" must be an odd number, so that a match always has a winner.');
    expect(wrong({}, { sport: 'gone' })).toBe('The sport of this category no longer exists.');
    expect(wrong({}, { id: 'gone' })).toBe('This category no longer exists.');
  });

  test('once a match has started only faculty changes the rules, and it is logged', () => {
    const same = rules('football');
    db.update('categories', 'sevens', { rules: same.toText() });
    save('coach', { id: 'sevens' }, { name: 'Renamed', rules: same });
    const changed = same.with([['pts_win', '2']]);
    for (const by of ['core', 'coach']) {
      expect(no(() => save(by, { id: 'sevens' }, { rules: changed }))).toBe('The rules of this category '
        + 'are locked because its matches have started. Only Faculty can change them now.');
    }
    save('faculty', { id: 'sevens' }, { rules: changed });
    expect(row('categories', 'sevens')).toMatchObject({ pts_win: 2, sport_id: 'football', engine: 'SCORE' });
    expect(last().detail).toBe('Rules of "New" changed after its matches had started');
  });

  test('a category from before there were rules opens with what it has', () => {
    const c = festivalOf(db).category('singles')!;
    const opened = categories.rulesToEdit({ ...c, rules: new RuleSet('') });
    expect([opened.isIndividual(), opened.isKnockout(), opened.get('pts_win')]).toEqual([true, true, '3']);
  });

  test('deleting', () => {
    expect(no(() => categories.deleteCategory(db, 'core', 'sevens')))
      .toBe('This category still has registrations or fixtures. Delete those first.');
    categories.deleteCategory(db, 'coach', save('coach', inFootball, {}));
  });
});

describe('registrations', () => {
  const MEMBERS = 'A, B\nC\nD\n\nE,F,G';
  const form = (more: Partial<registrations.RegistrationForm> = {}): registrations.RegistrationForm => ({
    branchId: 'cs', year: 2, name: '', teamLabel: '', contactName: ' Kim ', contactPhone: ' 9000000009 ',
    members: MEMBERS, ...more,
  });
  const add = (by: string, more = {}, category = 'sevens') =>
    registrations.saveRegistration(db, by, { category }, form(more));
  const edit = (by: string, id: string, more = {}) =>
    registrations.saveRegistration(db, by, { id }, form(more));
  const limit = (values: Record<string, string>, category = 'sevens') => db.update('categories', category,
    { rules: new RuleSet(String(row('categories', category).rules)).with(Object.entries(values)).toText() });

  test('a new team waits for approval and is named after branch and year', () => {
    expect(row('registrations', add('core'))).toMatchObject({ name: 'Computer Science — Year 2', branch_id: 'cs',
      year: 2, status: 'PENDING', contact_name: 'Kim', contact_phone: '9000000009',
      members: 'A\nB\nC\nD\nE\nF\nG', team_label: '' });
    expect(row('registrations', add('coach', { year: 4 })).name).toBe('Computer Science — Year 4');
    expect(row('registrations', add('core', { name: ' Solo ', year: 1 }, 'singles')))
      .toMatchObject({ name: 'Solo', members: '' });
  });

  test('who may register whom', () => {
    expect(no(() => add('cr'))).toBe(denied('Branch CR', 'register for this branch'));
    expect(no(() => add('asoo'))).toBe(denied('Asoo Core', 'register for this branch'));
    expect(no(() => add('coach', { name: 'X' }, 'singles'))).toBe(denied('Coach', 'register for this branch'));
    const id = add('cr', { branchId: 'it', year: 1 });
    edit('cr', id, { branchId: 'it', year: 1, contactName: 'Lee' });
    expect(no(() => edit('cr', id, { branchId: 'cs' })), 'not to another branch').toBe(denied('Branch CR', 'register for this branch'));
    registrations.setStatus(db, 'core', id, 'REJECTED');
    edit('cr', id, { branchId: 'it', year: 1 });
    expect(row('registrations', id).status, 'handed in again').toBe('PENDING');
    registrations.setStatus(db, 'core', id, 'APPROVED');
    expect(no(() => edit('cr', id, { branchId: 'it' }))).toBe(denied('Branch CR', 'edit this registration'));
    expect(no(() => registrations.deleteRegistration(db, 'cr', id))).toBe(denied('Branch CR', 'delete this registration'));
    for (const by of ['cr', 'asoo']) {
      expect(no(() => registrations.setStatus(db, by, id, 'REJECTED'))).toContain('approve or reject registrations');
    }
    expect(no(() => edit('cr', 'team-cs'))).toContain('edit this registration');
  });

  test('what is wrong with the form', () => {
    const wrong = (more: Partial<registrations.RegistrationForm>, category = 'sevens') =>
      no(() => add('core', more, category));
    expect(wrong({ branchId: null })).toBe('Choose the branch.');
    expect(wrong({ year: 0 })).toBe('Choose the academic year (1 to 4).');
    expect(wrong({ name: ' ' }, 'singles')).toBe('Participant name is required.');
    expect(wrong({ members: 'A,a' })).toBe('"a" is listed more than once in this team.');
    expect(wrong({ members: 'A' })).toBe('This category needs 7 to 10 players per team. You listed 1.');
    expect(wrong({ year: 3 })).toBe('This branch already has a team for that year in this category. '
      + 'Give the second team a label such as "Team B".');
    expect(wrong({ name: 'player ONE' }, 'singles')).toBe('"player ONE" is already registered in this category.');
    expect(wrong({}, 'gone')).toBe('The category of this registration no longer exists.');
    expect(no(() => edit('core', 'gone'))).toBe('This registration no longer exists.');
    festival.setBranchActive(db, 'faculty', 'cs', false);
    expect(wrong({})).toBe('This branch is deactivated. Choose an active branch.');
    edit('core', 'team-cs', { year: 3 }); // what is there can still be corrected
  });

  test('the year comes from the branch', () => {
    const branchId = festival.saveBranch(db, 'faculty', null, { name: 'Computer Science 2nd Year', code: 'CS2' });
    expect(row('registrations', add('core', { branchId, year: 0 })))
      .toMatchObject({ name: 'Computer Science 2nd Year', year: 2 });
    expect(no(() => add('core', { branchId, year: 3 }))).toBe('Computer Science 2nd Year is Year 2, so '
      + 'the academic year cannot be 3.');
    expect(no(() => add('core', { branchId, year: 0, teamLabel: 'B' }))).toBe('Computer Science 2nd Year '
      + 'already has a team in this category, and the category allows one team per branch and year.');
  });

  test('the limits of the category', () => {
    expect(no(() => add('core', { year: 3, teamLabel: 'Team B' }))).toBe('Computer Science already has a '
      + 'team for Year 3 in this category, and the category allows one team per branch and year.');
    limit({ teams_per_branch: '2' });
    db.update('registrations', 'team-cs', { team_label: 'Team A' });
    expect(no(() => add('core', { year: 3 }))).toBe('This is an additional team of Computer Science. '
      + 'Give it a label such as "Team B".');
    const second = add('core', { year: 3, teamLabel: 'Team B' });
    expect(row('registrations', second).name).toBe('Computer Science — Year 3 (Team B)');
    expect(no(() => add('core', { year: 3, teamLabel: 'Team C' }))).toBe('Computer Science already has 2 '
      + 'teams for Year 3 in this category, which is the most the category allows.');
    registrations.setStatus(db, 'core', second, 'REJECTED');
    add('core', { year: 3, teamLabel: 'Team C' }); // a rejected team does not count

    limit({ max_entries: '4' });
    expect(no(() => add('core', { year: 1 }))).toBe('This category is full: it accepts 4 entries.');
  });

  test('the deadline counts for new entries, and its own day is still in time', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 10, 23, 50) });
    db.update('categories', 'sevens', { deadline: '2027-01-10' });
    const id = add('core', { year: 1 });
    vi.setSystemTime(new Date(2027, 0, 11, 0, 10));
    expect(today()).toBe('2027-01-11');
    expect(no(() => add('faculty'))).toBe('The registration deadline (2027-01-10) has passed. Extend '
      + 'the deadline in the category settings first.');
    edit('core', id, { year: 1 });
    vi.useRealTimers();
  });

  test('a registration that plays stays', () => {
    expect(no(() => registrations.setStatus(db, 'core', 'team-it', 'REJECTED'))).toBe('This registration '
      + 'already has fixtures, so it must stay approved. Delete its fixtures first.');
    for (const id of ['team-it', 'runner']) {
      expect(no(() => registrations.deleteRegistration(db, 'core', id)))
        .toBe('This registration has fixtures. Delete its fixtures first.');
    }
    registrations.deleteRegistration(db, 'cr', 'waiting');
    expect(db.get('registrations', 'waiting')).toBeUndefined();
  });

  test('who sees what', () => {
    const seen = (by: string | null, of = { category: 'sevens' } as { category: string } | { branch: string }) =>
      festivalOf(db).registrationsFor(festivalOf(db).account(by) ?? null, of)
        .map((r) => `${r.id}${r.phone ? ' phone' : ''}`).sort();
    expect(seen(null)).toEqual(['team-cs', 'team-it']);
    for (const by of ['faculty', 'core', 'asoo', 'coach']) {
      expect(seen(by)).toEqual(['team-cs phone', 'team-it phone', 'waiting phone']);
    }
    expect(seen('cr')).toEqual(['team-cs', 'team-it phone', 'waiting phone']);
    expect(seen('coach', { category: 'singles' })).toEqual(['player-cs', 'player-it']);
  });
});

describe('fixtures', () => {
  const form = (more: Partial<fixtures.FixtureForm> = {}): fixtures.FixtureForm => ({ a: 'team-it', b: 'team-cs',
    date: '2027-01-20', time: '16:00', venue: ' Ground ', round: 'Semi-final', assignedTo: 'asoo', liveLink: '', ...more });
  const add = (by: string, more = {}, category = 'sevens') => fixtures.saveFixture(db, by, { category }, form(more));
  const edit = (by: string, id: string, more = {}, version = 1) =>
    fixtures.saveFixture(db, by, { id, version }, form(more));

  test('faculty, core and the coach of the sport add and change', () => {
    for (const by of ['faculty', 'core', 'coach']) {
      const id = add(by, { date: 'TBD', time: '', assignedTo: null });
      expect(row('matches', id)).toMatchObject({ match_date: 'TBD', match_time: '', venue: 'Ground',
        status: 'UPCOMING', is_final: 0, version: 1, updated_by: by, assigned_to: null, score_a: null });
      edit(by, id);
      expect(row('matches', id)).toMatchObject({ match_date: '2027-01-20', version: 2, assigned_to: 'asoo' });
    }
    const singles = { a: 'player-it', b: 'player-cs' };
    expect(no(() => add('coach', singles, 'singles'))).toBe(denied('Coach', 'create or edit fixtures'));
    for (const by of ['asoo', 'cr']) {
      expect(no(() => add(by))).toContain('create or edit fixtures');
      expect(no(() => edit(by, 'live'))).toContain('create or edit fixtures');
      expect(no(() => fixtures.deleteFixture(db, by, 'live'))).toContain('delete fixtures');
    }
  });

  test('what is wrong with the form', () => {
    const wrong = (more: Partial<fixtures.FixtureForm>, category = 'sevens') => no(() => add('core', more, category));
    expect(wrong({ a: null })).toBe('Choose both sides of the fixture.');
    expect(wrong({ b: 'team-it' })).toBe('A team cannot play against itself.');
    expect(wrong({ a: 'gone' })).toBe('One of the chosen sides no longer exists.');
    expect(wrong({ a: 'runner' })).toBe('Runner One is not registered in this category.');
    expect(wrong({ a: 'waiting' })).toBe('IT Waiting is not approved yet.');
    expect(wrong({ date: '' })).toBe('Choose the match date, or TBD if it is not decided yet.');
    expect(wrong({ date: '2027-13-01' })).toBe('Choose the match date, or TBD if it is not decided yet.');
    expect(wrong({ time: '25:00' })).toBe('The match time must look like 16:30.');
    expect(wrong({ round: ' ' })).toBe('Round or stage is required.');
    expect(wrong({ assignedTo: 'core' })).toBe('A match can only be assigned to an Asoo Core.');
    expect(wrong({ liveLink: 'https://cricheroes.com/x' })).toBe('A live-score link can only be added to a cricket fixture.');
    expect(wrong({}, 'gone')).toBe('The category of this fixture no longer exists.');
    expect(no(() => edit('core', 'gone'))).toBe('The category of this fixture no longer exists.');
    db.update('categories', 'sevens', { engine: 'CRICKET' });
    expect(wrong({ liveLink: 'https://evil.example/cricheroes.com' })).not.toBe('');
    add('core', { liveLink: 'https://cricheroes.com/scorecard/1/a/b' });
  });

  test('a match with a score keeps its teams, and a newer version wins', () => {
    expect(no(() => edit('core', 'live', { a: 'team-cs', b: 'team-it' })))
      .toBe('This match already has a score, so its teams cannot be changed.');
    db.update('matches', 'live', { version: 5 });
    expect(no(() => edit('core', 'live', {}, 1))).toBe('Someone else changed this match while you were '
      + 'editing it. Your changes were not saved. Open it again and retry.');
    edit('core', 'live', {}, 5);
    expect(row('matches', 'live')).toMatchObject({ score_a: 1, status: 'LIVE', version: 6 });
  });

  test('deleting takes the history with it, but never an official result', () => {
    expect(no(() => fixtures.deleteFixture(db, 'faculty', 'done'))).toBe('This result is official, so the '
      + 'fixture cannot be deleted. Reopen the result with a reason first.');
    fixtures.deleteFixture(db, 'coach', 'live');
    expect([db.count('score_audit'), db.count('match_events')]).toEqual([0, 0]);
  });
});

test('every change is in the queue for the server', () => {
  expect(db.pendingCount()).toBe(0);
  festival.addSport(db, 'core', 'chess');
  registrations.setStatus(db, 'core', 'waiting', 'APPROVED');
  expect(db.queued().map((l) => l.table)).toEqual(['sports', 'registrations']);
});
