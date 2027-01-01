import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Cloud } from '../src/cloud/cloud';
import { LocalDb } from '../src/data/localDb';
import { TABLES } from '../src/data/schema';
import { Problem, type Role } from '../src/model/access';
import { Unavailable } from '../src/sync/remoteStore';
import { change } from '../src/sync/change';
import { FakeAccounts, FakeIdentity, RoleFake } from './fakeCloud';
import { addFestival } from './festival';

const PASSWORD = 'invented 1';
const DAY = 24 * 60 * 60 * 1000;
const PEOPLE: [string, Role, string | null][] = [['faculty', 'FACULTY', null], ['core', 'CORE', null],
  ['asoo', 'ASOO_CORE', null], ['coach', 'COACH', null], ['cr', 'CAPTAIN', 'it']];
const PRIVATE = ['9000000001', '@flavium.test', 'Parent One', 'IT Waiting', 'Secret Name'];

let server: RoleFake, accounts: FakeAccounts;

interface Phone { db: LocalDb; cloud: Cloud; identity: FakeIdentity }

function run(db: LocalDb, identity: FakeIdentity): Phone {
  const cloud = new Cloud(db, server, identity);
  cloud.foreground();
  return { db, cloud, identity };
}
const phone = (name = 'this'): Phone => run(new LocalDb(), new FakeIdentity(accounts, name));
const everything = (db: LocalDb) =>
  JSON.stringify([TABLES.map((table) => db.all(table)), db.kept('who'), db.queued()]);
const isOut = (p: Phone) => vi.waitFor(() => expect(p.cloud.session.viewer()).toBeNull());
const sent = (p: Phone) => vi.waitFor(() => expect(p.cloud.status()).toMatchObject({ connected: true, pending: 0, syncing: false }));
const notices = (p: Phone) => p.cloud.takeNotices().join('\n');
function offline(p: Phone, off: boolean): void {
  server.offline = p.identity.offline = off;
  p.cloud.setOnline(!off);
}
const rename = (p: Phone) => p.db.update('registrations', 'team-it', { contact_name: 'Secret Name' });
const captain = () => server.all().find((r) => r.key === 'team-it')!.values.contact_name;

async function login(p: Phone, who = 'core', takeOver = false, password = PASSWORD) {
  const role = PEOPLE.find(([id]) => id === who)![1];
  return p.cloud.session.signIn(`${who}@flavium.test`, password, role, takeOver);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T10:00:00Z') });
  [server, accounts] = [new RoleFake(), new FakeAccounts()];
  const source = new LocalDb();
  addFestival(source);
  for (const table of TABLES) {
    for (const row of source.all(table)) {
      const key = table === 'coach_sports' ? `${row.user_id}|${row.sport_id}`
        : String(table === 'settings' ? row.name : row.id);
      await server.push(change(table, key, row), 0);
    }
  }
  for (const [id, role, branchId] of PEOPLE) {
    accounts.passwords.set(`${id}@flavium.test`, { uid: `uid-${id}`, password: PASSWORD });
    accounts.links.set(`uid-${id}`, id);
    accounts.profiles.set(id, { role, branchId, active: true });
  }
});
afterEach(() => vi.useRealTimers());

describe('logging in', () => {
  test.each(PEOPLE)('%s logs in and is that person with that role', async (id, role, branchId) => {
    const p = phone();
    await login(p, id);
    expect(p.cloud.session.viewer()).toMatchObject({ id, role, branchId, email: `${id}@flavium.test` });
    expect(accounts.sessions.get(`uid-${id}`)).toBe('this');
    expect(server.scope).toMatchObject({ role, branchId, sportIds: id === 'coach' ? ['football'] : [] });
    expect(p.db.get('registrations', 'team-it')!.contact_phone).toBe('9000000001');
  });

  test('refuses what is wrong, with the words of Android, and leaves nothing behind', async () => {
    const p = phone();
    await sent(p);
    const before = everything(p.db);
    const attempt = (email: string, password: string, role: Role) =>
      p.cloud.session.signIn(email, password, role, false).then(() => '', (e: Error) => e.message);
    const wrong = await attempt('core@flavium.test', 'guess', 'CORE');
    expect(wrong).toBe('Wrong email or password.');
    expect(await attempt('nobody@flavium.test', PASSWORD, 'CORE'), 'the same text').toBe(wrong);
    expect(await attempt('core@flavium.test', PASSWORD, 'FACULTY')).toBe('This account is not '
      + 'registered as Faculty. Go back and choose the role you were given.');
    accounts.links.delete('uid-core');
    expect(await attempt('core@flavium.test', PASSWORD, 'CORE')).toContain('not an account of the festival');
    accounts.profiles.get('asoo')!.active = false;
    expect(await attempt('asoo@flavium.test', PASSWORD, 'ASOO_CORE')).toContain('has been deactivated');
    expect(everything(p.db)).toBe(before);
    expect(p.identity.uid).toBeNull();
    expect(accounts.sessions.size).toBe(0);
    expect(p.db.keptNames()).toEqual([]);
  });

  test('without internet it says so and stays a visitor', async () => {
    const p = phone();
    await sent(p);
    offline(p, true);
    const error = await login(p).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Unavailable);
    expect(p.cloud.session.explain(error)).toBe('No internet connection. Try again when you are online.');
    expect(p.db.get('registrations', 'team-it')!.contact_phone).toBe('');
  });

  test('when the connection drops in the middle, no private row stays', async () => {
    const p = phone();
    await sent(p);
    const take = p.identity.take.bind(p.identity);
    p.identity.take = async (uid, over) => {
      const taken = await take(uid, over);
      server.offline = true;
      return taken;
    };
    await expect(login(p)).rejects.toBeInstanceOf(Unavailable);
    server.offline = false;
    expect(p.cloud.session.id()).toBeNull();
    for (const text of PRIVATE) {
      expect(everything(p.db)).not.toContain(text);
    }
    expect(accounts.sessions.size).toBe(0);
  });
});

describe('one device', () => {
  test('a second device is refused, and with a yes it signs the first one out', async () => {
    const [a, b] = [phone('a'), phone('b')];
    await login(a);
    expect(await login(b)).toBeNull();
    expect(b.cloud.session.viewer()).toBeNull();
    expect(b.identity.uid).toBeNull();
    expect(a.cloud.session.id()).toBe('core');

    expect(await login(b, 'core', true)).toMatchObject({ id: 'core' });
    await isOut(a);
    expect(notices(a)).toBe('You have been logged out because this account signed in on another device.');
    expect(accounts.sessions.get('uid-core'), 'the first does not free it').toBe('b');
    expect(everything(a.db)).not.toContain('9000000001');
  });

  test('a device that was offline during that sends nothing and loses nothing', async () => {
    const [a, b] = [phone('a'), phone('b')];
    await login(a);
    a.cloud.setOnline(false);
    a.cloud.background();
    rename(a);
    await login(b, 'core', true);
    a.cloud.foreground();
    a.cloud.setOnline(true);
    await isOut(a);
    expect(captain()).toBe('Captain One');
    const told = notices(a);
    expect(told).toContain('another device');
    expect(told).toContain('1 change had not reached the server yet.');
    expect(everything(a.db)).not.toContain('Secret Name');

    await b.cloud.session.signOut();
    await login(a);
    await sent(a);
    expect(captain()).toBe('Secret Name');
  });

  test.each(['signed in elsewhere', 'deactivated'])('%s while a change is on its way: refused, but not lost', async (how) => {
    const p = phone();
    await login(p);
    await sent(p);
    server.refuses = () => {
      if (how === 'deactivated') {
        accounts.profiles.set('core', { role: 'CORE', branchId: null, active: false });
      } else {
        accounts.sessions.set('uid-core', 'another');
      }
      return true;
    };
    rename(p);
    p.cloud.requestSync();
    await isOut(p);
    expect(notices(p)).toContain('1 change had not reached the server yet.');
    expect(everything(p.db)).not.toContain('Secret Name');
    server.refuses = () => false;
    accounts.sessions.clear();
    accounts.profiles.set('core', { role: 'CORE', branchId: null, active: true });
    await login(p);
    await sent(p);
    expect(captain()).toBe('Secret Name');
  });

  test('a record that is missing is put back before anything is sent', async () => {
    const p = phone();
    await login(p);
    await sent(p);
    p.cloud.background();
    accounts.hold('uid-core', undefined);
    rename(p);
    p.cloud.foreground();
    await sent(p);
    expect(accounts.sessions.get('uid-core')).toBe('this');
    expect(captain()).toBe('Secret Name');
  });
});

describe('logging out', () => {
  test('leaves only what a visitor may see, and frees the account', async () => {
    const [p, visitor] = [phone(), phone('v')];
    await login(p, 'faculty');
    expect(everything(p.db)).toContain('9000000001');
    await p.cloud.session.signOut();
    for (const text of PRIVATE) {
      expect(everything(p.db), text).not.toContain(text);
    }
    await sent(p);
    await sent(visitor);
    const rows = (x: Phone) => TABLES.map((t) => x.db.all(t).map((r) => JSON.stringify(r)).sort());
    expect(rows(p)).toEqual(rows(visitor));
    expect(p.db.keptNames()).toEqual([]);
    expect(accounts.sessions.size).toBe(0);
    expect(notices(p)).toBe('');
  });

  test('works without internet too', async () => {
    const p = phone();
    await login(p);
    offline(p, true);
    expect(await p.cloud.session.sendLast()).toBe(0);
    await p.cloud.session.signOut();
    expect(everything(p.db)).not.toContain('9000000001');
    expect(p.db.count('matches')).toBe(3);
    offline(p, false);
    expect(await login(p), 'the record still names this phone').toMatchObject({ id: 'core' });
  });

  test('sends what is waiting first', async () => {
    const p = phone();
    await login(p);
    await sent(p);
    rename(p);
    expect(await p.cloud.session.sendLast()).toBe(0);
    expect(captain()).toBe('Secret Name');
  });

  test('what cannot be sent is locked, unreadable, and sent after the next login', async () => {
    const p = phone();
    await login(p);
    offline(p, true);
    rename(p);
    p.db.insert('sports', { id: 'new', name: 'Secret Sport' });
    p.db.update('sports', 'new', { description: 'changed again' });
    expect(await p.cloud.session.sendLast()).toBe(2);
    await p.cloud.session.signOut();
    expect(p.db.pendingCount()).toBe(0);
    for (const text of [...PRIVATE, 'Secret Sport']) {
      expect(everything(p.db), text).not.toContain(text);
    }
    offline(p, false);

    // Somebody else uses the phone: they neither see it nor send it.
    await login(p, 'asoo');
    await sent(p);
    expect(p.cloud.session.hasLocked()).toBe(false);
    await p.cloud.session.signOut();
    expect(captain()).toBe('Captain One');

    await login(p);
    await sent(p);
    expect(captain()).toBe('Secret Name');
    expect(server.all().find((r) => r.key === 'new')!.values).toMatchObject({ description: 'changed again' });
    expect(notices(p)).toBe('2 changes from before you logged out are being sent now.');
    expect(p.cloud.session.hasLocked()).toBe(false);
  });

  test('a locked change never overwrites a newer version', async () => {
    const [p, other] = [phone(), phone('other')];
    await login(p);
    offline(p, true);
    rename(p);
    await p.cloud.session.signOut();
    offline(p, false);
    await login(other, 'faculty');
    other.db.update('registrations', 'team-it', { contact_name: 'Newer' });
    other.cloud.requestSync();
    await sent(other);
    await login(p);
    await sent(p);
    expect(captain()).toBe('Newer');
    expect(p.db.get('registrations', 'team-it')!.contact_name).toBe('Newer');
    expect(notices(p)).toContain('someone else changed it first');
  });

  test('after a password reset the earlier password still opens them', async () => {
    const p = phone();
    await login(p);
    offline(p, true);
    rename(p);
    await p.cloud.session.signOut();
    offline(p, false);
    accounts.passwords.get('core@flavium.test')!.password = 'another 2';
    await login(p, 'core', false, 'another 2');
    expect(p.cloud.session.hasLocked()).toBe(true);
    expect(await p.cloud.session.takeBack('wrong')).toBe(false);
    expect(await p.cloud.session.takeBack(PASSWORD)).toBe(true);
    p.cloud.requestSync();
    await sent(p);
    expect(captain()).toBe('Secret Name');
  });

  test('after changing the password here, the new one opens them', async () => {
    const p = phone();
    await login(p);
    await expect(p.cloud.session.changePassword('wrong', 'another 2')).rejects.toBeInstanceOf(Problem);
    await p.cloud.session.changePassword(PASSWORD, 'another 2');
    offline(p, true);
    rename(p);
    await p.cloud.session.signOut();
    offline(p, false);
    await login(p, 'core', false, 'another 2');
    await sent(p);
    expect(captain()).toBe('Secret Name');
  });
});

describe('a session ends', () => {
  test('after seven days without use, not before', async () => {
    const p = phone();
    await login(p);
    const open = async (after: number) => {
      p.cloud.background();
      vi.setSystemTime(Date.now() + after);
      p.cloud.foreground();
      await sent(p);
    };
    await open(6.9 * DAY);
    expect(p.cloud.session.id()).toBe('core');
    await open(6.9 * DAY);
    expect(p.cloud.session.id(), 'each use counts').toBe('core');
    await open(7.1 * DAY);
    await isOut(p);
    expect(notices(p)).toBe('Your session expired because it was not used for a long time. Log in again.');
    expect(everything(p.db)).not.toContain('9000000001');
  });

  test('when the account is deactivated or removed; what is waiting is locked', async () => {
    for (const how of ['deactivated', 'removed']) {
      const [p, faculty] = [phone('p'), phone('f')];
      await login(faculty, 'faculty', true);
      await login(p, how === 'removed' ? 'coach' : 'core', true);
      p.cloud.background();
      const id = p.cloud.session.id()!;
      rename(p);
      if (how === 'removed') {
        faculty.db.delete('users', id);
      } else {
        faculty.db.update('users', id, { active: 0 });
      }
      faculty.cloud.requestSync();
      await sent(faculty);
      p.cloud.foreground();
      await isOut(p);
      expect(captain(), how).toBe('Captain One');
      expect(notices(p)).toContain('has been deactivated');
      expect(everything(p.db)).not.toContain('9000000001');
    }
  });

  test('when the server stops showing rows, the phone finds out why', async () => {
    const p = phone();
    await login(p, 'cr');
    await sent(p);
    accounts.profiles.set('cr', { role: 'ASOO_CORE', branchId: null, active: true });
    const row = server.all().find((r) => r.key === 'cr')!;
    await server.push({ ...row, values: { ...row.values, role: 'ASOO_CORE', branch_id: null } }, row.rev);
    server.failed('refused', true);
    await vi.waitFor(() => expect(server.scope).toMatchObject({ role: 'ASOO_CORE', branchId: null }));
    accounts.profiles.set('cr', { role: 'CAPTAIN', branchId: 'it', active: false });
    server.failed('refused', true);
    await isOut(p);
    expect(notices(p)).toContain('has been deactivated');
    expect(everything(p.db)).not.toContain('9000000001');
  });

  test('when Firebase ends the sign-in', async () => {
    const p = phone();
    await login(p);
    await p.identity.signOut();
    await isOut(p);
    expect(notices(p)).toBe('You have been logged out. Log in again to continue.');
  });

  test('a change of role or branch counts at once', async () => {
    const p = phone();
    await login(p, 'cr');
    const [row] = server.all().filter((r) => r.key === 'cr');
    const rev = await server.push({ ...row!, values: { ...row!.values, branch_id: 'cs' } }, row!.rev);
    server.heard({ source: 'public', upTo: rev, changes: server.all().filter((r) => r.rev === rev) });
    await vi.waitFor(() => expect(server.scope).toMatchObject({ role: 'CAPTAIN', branchId: 'cs' }));
    await sent(p);
    expect(p.cloud.session.viewer()).toMatchObject({ branchId: 'cs' });
  });
});

describe('opening the app again', () => {
  const NAME = 'session';
  const memory = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k), key: (i: number) => [...map.keys()][i] ?? null,
      get length() { return map.size; } };
  };
  beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

  test('the person is still logged in, and the locked changes survive a restart', async () => {
    const [storage, identity] = [memory(), new FakeIdentity(accounts)];
    let p = run(await LocalDb.open(NAME, storage), identity);
    await login(p);
    p.cloud.background();
    await p.db.close();
    p = run(await LocalDb.open(NAME, storage), identity);
    await sent(p);
    expect(p.cloud.session.id()).toBe('core');
    offline(p, true);
    rename(p);
    await p.cloud.session.signOut();
    p.cloud.background();
    await p.db.close();
    expect(storage.length, 'only the turn').toBe(1);
    offline(p, false);
    p = run(await LocalDb.open(NAME, storage), identity);
    await login(p);
    await sent(p);
    expect(captain()).toBe('Secret Name');
  });

  test('closed in the middle of a login or logout, it is logged out completely', async () => {
    const storage = memory();
    const identity = new FakeIdentity(accounts);
    let p = run(await LocalDb.open(NAME, storage), identity);
    await login(p);
    p.cloud.background();
    await p.db.close();
    identity.uid = null; // Firebase signed out, the rest did not happen
    p = run(await LocalDb.open(NAME, storage), identity);
    await isOut(p);
    await vi.waitFor(() => expect(everything(p.db)).not.toContain('9000000001'));
    p.cloud.background();
    await p.db.close();
    identity.uid = 'uid-core'; // Firebase signed in, the rest did not happen
    p = run(await LocalDb.open(NAME, storage), identity);
    await vi.waitFor(() => expect(identity.uid).toBeNull());
    expect(p.cloud.session.viewer()).toBeNull();
  });
});
