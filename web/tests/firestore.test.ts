import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  connectFirestoreEmulator, deleteDoc, doc, disableNetwork, enableNetwork, getDoc, getDocs,
  initializeFirestore, collection, memoryLocalCache, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { FirestoreRemoteStore, type Scope } from '../src/cloud/firestoreRemoteStore';
import { keepSession, releaseSession } from '../src/cloud/sessionRecord';
import { LocalDb } from '../src/data/localDb';
import { TABLES, type Row, type TableName } from '../src/data/schema';
import { change } from '../src/sync/change';
import { deviceId } from '../src/sync/device';
import { Refused } from '../src/sync/remoteStore';
import { SyncEngine } from '../src/sync/syncEngine';
import { addFestival, newId, score, scoreOf } from './festival';

// FirestoreEmulatorInstrumentedTest.java, the parts about sync, sessions and privacy. Uses the
// real firestore.rules in the Firebase emulators on this computer:
//   firebase emulators:start --only firestore,auth --project demo-flavium
// Nothing here can reach a real project.

const PROJECT = 'demo-flavium';
const HOST = '127.0.0.1';

interface Device {
  app: FirebaseApp;
  firestore: Firestore;
  db: LocalDb;
  store: FirestoreRemoteStore;
  sync: SyncEngine;
  id: number;
  uid: string;
}

let devices: Device[] = [];
let faculty: Device;

async function device(): Promise<Device> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'emulator-only' }, newId());
  const firestore = initializeFirestore(app, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(firestore, HOST, 8080);
  const db = new LocalDb();
  const id = deviceId(db);
  const store = new FirestoreRemoteStore(firestore, id);
  const made = { app, firestore, db, store, sync: new SyncEngine(db, store), id, uid: '' };
  devices.push(made);
  return made;
}

async function signUp(d: Device): Promise<void> {
  const auth = getAuth(d.app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const made = await createUserWithEmailAndPassword(auth, `${newId()}@flavium.test`,
    crypto.randomUUID());
  d.uid = made.user.uid;
}

const sessionOf = (d: Device) => doc(d.firestore, `festivals/main/sessions/${d.uid}`);

/** A device on which an account of the festival is signed in. */
async function organiser(user: string, scope: Partial<Scope>): Promise<Device> {
  const d = await device();
  await signUp(d);
  await setDoc(doc(faculty.firestore, `festivals/main/links/${d.uid}`), { userId: user });
  await keepSession(d.firestore, sessionOf(d), d.id, 'Test (web test)');
  d.store.setScope({ uid: d.uid, role: null, branchId: null, sportIds: [], ...scope });
  await d.sync.connect();
  return d;
}

const core = () => organiser('core', { role: 'CORE' });

async function visitor(): Promise<Device> {
  const d = await device();
  await d.sync.connect();
  return d;
}

// ----- The festival on the server. It is put there once, through the rules, and copied back
// before each test, so every test starts with exactly the same.

const DOCUMENTS = `projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };
const FACULTY = { email: 'faculty@flavium.test', password: crypto.randomUUID() };
let saved: { name: string; fields: unknown }[] = [];

const wipe = (port: number, path: string) => fetch(
  `http://${HOST}:${port}/emulator/v1/projects/${PROJECT}/${path}`, { method: 'DELETE', headers: OWNER });

async function facultyDevice(create: boolean): Promise<Device> {
  const d = await device();
  const auth = getAuth(d.app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const signIn = create ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
  d.uid = (await signIn(auth, FACULTY.email, FACULTY.password)).user.uid;
  d.store.setScope({ uid: d.uid, role: 'FACULTY', branchId: null, sportIds: [] });
  return d;
}

beforeAll(async () => {
  await fetch(`http://${HOST}:8080/`).catch(() => {
    throw new Error('Start the Firebase emulators first (see web/README.md).');
  });
  await Promise.all([wipe(8080, 'databases/(default)/documents'), wipe(9099, 'accounts')]);
  // Android puts a festival online; here the test does it, with the uploader's rights.
  const d = await facultyDevice(true);
  const main = doc(d.firestore, 'festivals/main');
  await setDoc(main, { owner: d.id, ownerUid: d.uid, ready: false, rev: 0 });
  await setDoc(doc(d.firestore, `festivals/main/links/${d.uid}`), { userId: 'faculty' });
  d.db.setCapturing(true);
  addFestival(d.db);
  await d.sync.pushPending();
  expect(d.sync.takeNotices()).toEqual([]);
  await updateDoc(main, { ready: true });
  for (const path of ['festivals', 'festivals/main/pub', 'festivals/main/priv', 'festivals/main/links']) {
    const answer = await fetch(`http://${HOST}:8080/v1/${DOCUMENTS}/${path}?pageSize=300`, { headers: OWNER });
    const { documents } = await answer.json() as { documents: typeof saved };
    saved.push(...documents.map(({ name, fields }) => ({ name, fields })));
  }
  await deleteApp(d.app);
  devices = [];
}, 60_000);

beforeEach(async () => {
  await wipe(8080, 'databases/(default)/documents');
  const answer = await fetch(`http://${HOST}:8080/v1/${DOCUMENTS}:commit`, {
    method: 'POST', headers: OWNER,
    body: JSON.stringify({ writes: saved.map((update) => ({ update })) }),
  });
  expect(answer.ok).toBe(true);
  faculty = await facultyDevice(false);
  await keepSession(faculty.firestore, sessionOf(faculty), faculty.id, 'Test (web test)');
  await faculty.sync.connect();
});

afterEach(async () => {
  await Promise.all(devices.map((d) => deleteApp(d.app)));
  devices = [];
});

/** What the server keeps of a row, changed, so it can be sent past the app. */
async function edited(table: TableName, key: string, values: Row) {
  const row = (await faculty.store.get(table, key))!;
  return { ...row, values: { ...row.values, ...values } };
}

const refused = (attempt: Promise<unknown>) => expect(attempt).rejects.toBeInstanceOf(Refused);

async function until(what: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !what(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(what()).toBe(true);
}

describe('who receives what', () => {
  test('faculty and core receive everything that is theirs', async () => {
    const d = await core();
    for (const table of TABLES) {
      const expected = table === 'admin_audit' ? 0 : faculty.db.count(table);
      expect(d.db.count(table), table).toBe(expected);
    }
    expect(d.db.get('registrations', 'team-it')!.contact_phone).toBe('9000000001');
    expect(d.db.get('users', 'asoo')!.email).toBe('asoo@flavium.test');
    expect(d.sync.takeNotices()).toEqual([]);
  });

  test('a visitor receives the public part only, and nothing about organisers', async () => {
    const d = await visitor();
    expect(d.db.count('matches')).toBe(3);
    expect(d.db.get('registrations', 'waiting')).toBeUndefined();
    for (const table of ['users', 'settings', 'score_audit', 'event_audit', 'admin_audit',
      'coach_sports'] as const) {
      expect(d.db.count(table), table).toBe(0);
    }
    const everything = JSON.stringify(TABLES.map((table) => d.db.all(table)));
    for (const hidden of ['9000000001', 'asoo', '@', 'Parent One', 'IT Waiting']) {
      expect(everything, hidden).not.toContain(hidden);
    }
    expect(d.sync.takeNotices()).toEqual([]);
  });

  test('a branch CR receives the complete registrations of their own branch only', async () => {
    const d = await organiser('cr', { role: 'CAPTAIN', branchId: 'it' });
    expect(d.db.get('registrations', 'team-it')!.contact_phone).toBe('9000000001');
    expect(d.db.get('registrations', 'waiting')).toBeDefined();
    expect(d.db.get('registrations', 'team-cs')!.contact_phone).toBe('');
    expect(d.db.count('score_audit')).toBe(0);
  });

  test('a coach receives private rows of their own sports only', async () => {
    const d = await organiser('coach', { role: 'COACH', sportIds: ['football'] });
    expect(d.db.get('registrations', 'team-it')!.contact_phone).toBe('9000000001');
    expect(d.db.get('registrations', 'player-it')!.contact_phone).toBe('');
    expect(d.db.count('score_audit')).toBe(1);
    // Asking for more than that is refused by the server, whatever the app asks.
    d.store.setScope({ uid: d.uid, role: 'COACH', branchId: null, sportIds: ['badminton'] });
    await refused(d.store.changesSince('sport:badminton', 0));
    d.store.setScope({ uid: d.uid, role: 'FACULTY', branchId: null, sportIds: [] });
    await refused(d.store.changesSince('faculty', 0));
  });

  test('after logout the device keeps only what the public may see', async () => {
    const d = await core();
    await releaseSession(d.firestore, sessionOf(d), d.id);
    await getAuth(d.app).signOut();
    d.store.setScope(null);
    expect(await d.sync.replaceWithServerView()).toBe(true);
    const everything = JSON.stringify(TABLES.map((table) => d.db.all(table)));
    expect(everything).not.toContain('9000000001');
    expect(everything).not.toContain('@');
    expect(d.db.count('score_audit')).toBe(0);
    expect(d.db.count('matches')).toBe(3);
  });

  test('a visitor who logs in gets the complete rows', async () => {
    const d = await visitor();
    await signUp(d);
    await setDoc(doc(faculty.firestore, `festivals/main/links/${d.uid}`), { userId: 'asoo' });
    await keepSession(d.firestore, sessionOf(d), d.id, 'Test (web test)');
    d.store.setScope({ uid: d.uid, role: 'ASOO_CORE', branchId: null, sportIds: [] });
    expect(await d.sync.sync()).toBe(true);
    expect(d.db.get('matches', 'live')!.assigned_to).toBe('asoo');
    expect(d.db.get('users', 'core')!.email).toBe('core@hidden.invalid');
    expect(d.db.get('registrations', 'team-it')!.contact_phone).toBe('9000000001');
    expect(d.sync.takeNotices()).toEqual([]);
    score(d.db, 'asoo', 'live', 2, 0);
    await d.sync.sync();
    expect(d.sync.takeNotices()).toEqual([]);
    expect((await faculty.store.get('matches', 'live'))!.values.score_a).toBe(2);
  });
});

describe('changes between devices', () => {
  test('a score arrives on another device without asking, for visitors too', async () => {
    const [d, v] = [await core(), await visitor()];
    const stops = [d, v].map((x) => x.store.listen((s) => x.sync.cursor(s),
      (batch) => void x.sync.apply(batch), (message) => { throw new Error(message); }));
    score(faculty.db, 'faculty', 'live', 6, 1);
    await faculty.sync.pushPending();
    await until(() => scoreOf(d.db, 'live') === '6 - 1' && scoreOf(v.db, 'live') === '6 - 1');
    await until(() => d.db.count('score_audit') === 2);
    expect(v.db.get('matches', 'live')!.updated_by).toBeNull();

    // A listener that lost the connection catches up when it returns.
    await disableNetwork(v.firestore);
    score(faculty.db, 'faculty', 'live', 7, 1);
    faculty.db.delete('event_rounds', 'race');
    await faculty.sync.pushPending();
    expect(scoreOf(v.db, 'live')).toBe('6 - 1');
    await enableNetwork(v.firestore);
    await until(() => scoreOf(v.db, 'live') === '7 - 1' && v.db.count('event_entries') === 0);
    stops.forEach((stop) => stop());
    expect([...d.sync.takeNotices(), ...v.sync.takeNotices()]).toEqual([]);
  });

  test('two devices changing one match end with one score and one history', async () => {
    const d = await core();
    score(faculty.db, 'faculty', 'live', 5, 0);
    score(d.db, 'core', 'live', 0, 5);
    await Promise.all([faculty.sync.pushPending(), d.sync.pushPending()]);
    await Promise.all([faculty.sync.sync(), d.sync.sync()]);
    expect(scoreOf(d.db, 'live')).toBe(scoreOf(faculty.db, 'live'));
    expect(d.db.count('score_audit')).toBe(2);
    expect(faculty.db.count('score_audit')).toBe(2);
    expect(faculty.sync.takeNotices().length + d.sync.takeNotices().length).toBe(1);
  });

  test('writing different rows at the same moment loses nothing', async () => {
    const d = await core();
    for (let i = 0; i < 8; i++) {
      faculty.db.insert('sports', { id: `f${i}`, name: `From faculty ${i}` });
      d.db.insert('sports', { id: `c${i}`, name: `From core ${i}` });
    }
    await Promise.all([faculty.sync.pushPending(), d.sync.pushPending()]);
    await Promise.all([faculty.sync.pull(), d.sync.pull()]);
    expect(faculty.db.count('sports')).toBe(19);
    expect(d.db.count('sports')).toBe(19);
    expect([...faculty.sync.takeNotices(), ...d.sync.takeNotices()]).toEqual([]);
  });

  test('a registration made by a branch CR reaches faculty, approval comes back to all', async () => {
    const [d, v] = [await organiser('cr', { role: 'CAPTAIN', branchId: 'it' }), await visitor()];
    d.db.insert('registrations', { id: 'r', category_id: 'mile', name: 'Runner Two',
      contact_phone: '9000000002', branch_id: 'it', status: 'PENDING', created_at: 5 });
    await d.sync.sync();
    await Promise.all([faculty.sync.pull(), v.sync.pull()]);
    expect(faculty.db.get('registrations', 'r')!.contact_phone).toBe('9000000002');
    expect(v.db.get('registrations', 'r')).toBeUndefined();
    faculty.db.update('registrations', 'r', { status: 'APPROVED' });
    await faculty.sync.sync();
    await Promise.all([d.sync.pull(), v.sync.pull()]);
    expect(d.db.get('registrations', 'r')).toMatchObject({ status: 'APPROVED',
      contact_phone: '9000000002' });
    expect(v.db.get('registrations', 'r')).toMatchObject({ name: 'Runner Two', contact_phone: '' });
  });

  test('a removed row keeps nothing but its marker, and everyone hears of it', async () => {
    const v = await visitor();
    faculty.db.delete('matches', 'live');
    await faculty.sync.sync();
    await v.sync.pull();
    expect(v.db.get('matches', 'live')).toBeUndefined();
    const stored = (await getDoc(doc(v.firestore, 'festivals/main/pub/matches:live'))).data()!;
    expect(stored).toMatchObject({ del: true, v: {} });
    expect(faculty.sync.takeNotices()).toEqual([]);
  });

  test('a device number and every value are stored exactly as sent', async () => {
    score(faculty.db, 'faculty', 'live', 3, 3);
    await faculty.sync.sync();
    const stored = (await getDoc(doc(faculty.firestore, 'festivals/main/pub/matches:live'))).data()!;
    expect(stored.dev).toBe(faculty.id);
    expect(stored.v).toEqual(faculty.db.get('matches', 'live'));
  });
});

describe('the server refuses, whatever the app does', () => {
  test('people without an account cannot write or read private rows', async () => {
    const v = await visitor();
    const main = collection(v.firestore, 'festivals/main/priv');
    await expect(getDocs(main)).rejects.toMatchObject({ code: 'permission-denied' });
    const forged = await edited('matches', 'live', { score_a: 99 });
    await refused(v.store.push(forged, forged.rev));
    // A sign-in that nobody linked to an account has no more rights than a visitor.
    await signUp(v);
    v.store.setScope({ uid: v.uid, role: 'FACULTY', branchId: null, sportIds: [] });
    await refused(v.store.changesSince('faculty', 0));
    await refused(v.store.push(forged, forged.rev));
    await expect(setDoc(doc(v.firestore, `festivals/main/links/${v.uid}`), { userId: 'faculty' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(sessionOf(v), { dev: v.id })).rejects
      .toMatchObject({ code: 'permission-denied' });
  });

  test('each role is held to its own work', async () => {
    const [asoo, coach, cr, c] = await Promise.all([
      organiser('asoo', { role: 'ASOO_CORE' }),
      organiser('coach', { role: 'COACH', sportIds: ['football'] }),
      organiser('cr', { role: 'CAPTAIN', branchId: 'it' }), core()]);
    const attempt = async (d: Device, table: TableName, key: string, values: Row) => {
      const row = await edited(table, key, values);
      return d.store.push(row, row.rev);
    };
    await attempt(asoo, 'matches', 'live', { score_a: 2, version: 2 });
    await attempt(coach, 'matches', 'live', { venue: 'Ground 2' });
    await Promise.all([
      refused(attempt(asoo, 'matches', 'live', { venue: 'Elsewhere' })),
      refused(attempt(asoo, 'matches', 'next', { score_a: 1 })),
      refused(attempt(asoo, 'sports', 'football', { name: 'X' })),
      refused(attempt(coach, 'matches', 'next', { venue: 'Elsewhere' })),
      refused(attempt(coach, 'sports', 'football', { name: 'X' })),
      refused(attempt(cr, 'registrations', 'team-cs', { name: 'X' })),
      refused(attempt(cr, 'registrations', 'waiting', { status: 'APPROVED' })),
      refused(attempt(cr, 'matches', 'live', { score_a: 9 })),
      refused(attempt(c, 'settings', 'core_can_finalise', { value: 0 })),
      refused(attempt(c, 'users', 'faculty', { active: 0 })),
      refused(attempt(c, 'users', 'asoo', { role: 'FACULTY' })),
    ]);
  });

  test('histories and the log cannot be changed, forged or removed', async () => {
    const c = await core();
    const audit = await edited('score_audit', 'audit-1', { new_score: '9 - 0' });
    await refused(c.store.push(audit, audit.rev));
    await refused(faculty.store.push(audit, audit.rev));
    const log = (await faculty.store.get('admin_audit', 'log-1'))!;
    await refused(faculty.store.push({ ...log, values: { ...log.values, detail: 'x' } }, log.rev));
    await refused(faculty.store.push(change('admin_audit', 'log-1', null), log.rev));
    await refused(c.store.push(change('score_audit', 'f', { ...audit.values, id: 'f',
      changed_by: 'asoo' }, { sport: 'football' }), 0));
  });

  test('a password, a forged number and a real deletion are refused', async () => {
    const user = await edited('users', 'core', { password_hash: 'x' });
    await refused(faculty.store.push(user, user.rev));
    const match = doc(faculty.firestore, 'festivals/main/pub/matches:live');
    const stored = (await getDoc(match)).data()!;
    await expect(setDoc(match, { ...stored, rev: 9999 })).rejects
      .toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(faculty.firestore, 'festivals/main'), { rev: 9999 })).rejects
      .toMatchObject({ code: 'permission-denied' });
    await expect(deleteDoc(match)).rejects.toMatchObject({ code: 'permission-denied' });
  });

  test('a change the server refuses is undone on the device', async () => {
    const d = await organiser('asoo', { role: 'ASOO_CORE' });
    d.db.update('matches', 'live', { venue: 'Elsewhere' });
    d.db.update('registrations', 'team-cs', { name: 'Changed' });
    await d.sync.sync();
    expect(d.db.get('matches', 'live')!.venue).toBe('');
    expect(d.db.get('registrations', 'team-cs')!.name).toBe('CS Tigers');
    expect(d.db.pendingCount()).toBe(0);
    expect(d.sync.takeNotices()).toHaveLength(2);
  });
});

/**
 * Everything that stage 3 can change, sent straight to the server by every role. The screens do
 * not offer what is refused here; this is what happens when somebody gets past the screens.
 */
describe('the management of the festival, role by role', () => {
  type Who = 'faculty' | 'core' | 'asoo' | 'coach' | 'cr';
  const SCOPES: Record<Who, Partial<Scope>> = {
    faculty: { role: 'FACULTY' }, core: { role: 'CORE' }, asoo: { role: 'ASOO_CORE' },
    coach: { role: 'COACH', sportIds: ['football'] }, cr: { role: 'CAPTAIN', branchId: 'it' },
  };
  const everyone = Object.keys(SCOPES) as Who[];

  /** A new row with all its columns, as the app would make it. */
  function made(table: TableName, values: Row, where: { branch?: string; sport?: string } = {}) {
    const db = new LocalDb();
    addFestival(db);
    db.insert(table, values);
    const row = db.all(table).at(-1)!;
    const key = table === 'coach_sports' ? `${row.user_id}|${row.sport_id}` : String(row.id);
    return () => Promise.resolve(change(table, key, row, where));
  }
  const removed = (table: TableName, key: string) => async () => {
    const row = (await faculty.store.get(table, key))!;
    return { ...row, deleted: true, values: {} };
  };
  const user = (id: string, role: string, branch: string | null = null) => made('users',
    { id, name: id, email: `${id}@x`, role, branch_id: branch }, { branch: branch ?? '' });
  const team = (id: string, branch: string, status: string, category = 'sevens', sport = 'football') =>
    made('registrations', { id, category_id: category, name: id, contact_name: 'x', branch_id: branch,
      created_at: 1, status }, { branch, sport });
  const game = { status: 'UPCOMING', team_a_id: 'team-it', team_b_id: 'team-cs', match_date: 'TBD',
    round: 'R', updated_at: 1 };
  const log = (by: string) => made('admin_audit',
    { id: `log-of-${by}`, actor_id: by, actor_name: by, changed_at: 1, action: 'X' });
  const of = (table: TableName, key: string, values: Row) => () => edited(table, key, values);

  // What is done, by whom it is accepted, and the change itself.
  const actions: [string, string, () => Promise<Awaited<ReturnType<typeof edited>>>][] = [
    ['add a branch', 'faculty', made('branches', { id: 'new', name: 'New', code: 'N' })],
    ['rename a branch', 'faculty', of('branches', 'cs', { name: 'X' })],
    ['remove a branch', 'faculty', of('branches', 'cs', { active: 0 })],
    ['add a sport', 'faculty core', made('sports', { id: 'chess', name: 'Chess', template_key: 'chess' })],
    ['rename a sport', 'faculty core', of('sports', 'football', { name: 'X' })],
    ['delete a sport', 'faculty core', removed('sports', 'athletics')],
    ['add a category in football', 'faculty core coach', made('categories', { id: 'c1', sport_id: 'football',
      name: 'C1', type: 'TEAM', min_size: 1, max_size: 2, format: 'LEAGUE', pts_win: 3, pts_draw: 1,
      pts_loss: 0 }, { sport: 'football' })],
    ['change the rules in football', 'faculty core coach', of('categories', 'sevens', { pts_win: 2 })],
    ['change the rules in badminton', 'faculty core', of('categories', 'singles', { pts_win: 2 })],
    ['delete a category in badminton', 'faculty core', removed('categories', 'singles')],
    ['register a team of IT', 'faculty core coach cr', team('r1', 'it', 'PENDING')],
    ['register an approved team of IT', 'faculty core coach', team('r2', 'it', 'APPROVED')],
    ['register a team of CS', 'faculty core coach', team('r3', 'cs', 'PENDING')],
    ['register a player of IT', 'faculty core cr', team('r4', 'it', 'PENDING', 'singles', 'badminton')],
    ['correct a waiting team of IT', 'faculty core coach cr', of('registrations', 'waiting', { year: 1 })],
    ['move a waiting team to CS', 'faculty core coach', async () => ({
      ...await edited('registrations', 'waiting', { branch_id: 'cs' }), branch: 'cs' })],
    ['approve a team', 'faculty core coach', of('registrations', 'waiting', { status: 'APPROVED' })],
    ['change an approved team of IT', 'faculty core coach', of('registrations', 'team-it', { name: 'X' })],
    ['change its logo', 'faculty core coach cr', of('registrations', 'team-it', { logo_path: 'x' })],
    ['change a team of CS', 'faculty core coach', of('registrations', 'team-cs', { name: 'X' })],
    ['delete a waiting team of IT', 'faculty core coach cr', removed('registrations', 'waiting')],
    ['delete an approved team of IT', 'faculty core coach', removed('registrations', 'team-it')],
    ['add a fixture in football', 'faculty core coach', made('matches',
      { ...game, id: 'm1', category_id: 'sevens' }, { sport: 'football' })],
    ['change a fixture in football', 'faculty core coach', of('matches', 'live', { venue: 'X' })],
    ['assign a fixture to somebody', 'faculty core coach', of('matches', 'live', { assigned_to: 'x' })],
    ['change a fixture in badminton', 'faculty core', of('matches', 'next', { venue: 'X' })],
    ['delete a fixture in football', 'faculty core coach', removed('matches', 'live')],
    ['add an Asoo Core', 'faculty core', user('u1', 'ASOO_CORE')],
    ['add a Branch CR', 'faculty core', user('u2', 'CAPTAIN', 'cs')],
    ['add a Coach', 'faculty', user('u3', 'COACH')],
    ['add a Core', 'faculty', user('u4', 'CORE')],
    ['add a Faculty', 'faculty', user('u5', 'FACULTY')],
    ['deactivate an Asoo Core', 'faculty core', of('users', 'asoo', { active: 0 })],
    ['make an Asoo Core a Core', 'faculty', of('users', 'asoo', { role: 'CORE' })],
    ['make a Core a Faculty', 'faculty', of('users', 'core', { role: 'FACULTY' })],
    ['make a Coach a Faculty', 'faculty', of('users', 'coach', { role: 'FACULTY' })],
    ['give a Branch CR another branch', 'faculty core', async () => ({
      ...await edited('users', 'cr', { branch_id: 'cs' }), branch: 'cs' })],
    ['remove a Coach', 'faculty', removed('users', 'coach')],
    ['give a Coach another sport', 'faculty', made('coach_sports', { user_id: 'coach', sport_id: 'badminton' })],
    ['change a switch', 'faculty', of('settings', 'core_can_finalise', { value: 0 })],
    ['write in the log as Faculty', 'faculty', log('faculty')],
    // The rules let Faculty do this too; the app always writes the name of whoever does it.
    ['write in the log as Core', 'faculty core', log('core')],
  ];

  /** Puts the festival back as it was, so each answer is about one change only. */
  const restore = async () => {
    await fetch(`http://${HOST}:8080/v1/${DOCUMENTS}:commit`, { method: 'POST', headers: OWNER,
      body: JSON.stringify({ writes: saved.filter((d) => !/links|main$/.test(d.name)).map((update) => ({ update })) }) });
  };
  const send = async (d: Device, make: (typeof actions)[number][2]) => {
    const row = await make();
    return d.store.push(row, row.rev);
  };
  /** What must be refused goes out together: nothing of it changes anything for the rest. */
  const allRefused = (d: Device, list: typeof actions) => Promise.all(list.map(([name, , make]) =>
    expect(send(d, make), name).rejects.toBeInstanceOf(Refused)));

  test.each(everyone)('%s', async (who) => {
    const d = who === 'faculty' ? faculty : await organiser(who, SCOPES[who]);
    const may = ([, by]: (typeof actions)[number]) => by.split(' ').includes(who);
    await allRefused(d, actions.filter((action) => !may(action)));
    for (const [name, , make] of actions.filter(may)) {
      await expect(send(d, make), name).resolves.toBeDefined();
      await restore();
    }
  }, 60_000);

  test('a visitor, a deactivated account and a device that was signed out: nothing', async () => {
    const off = await organiser('core', { role: 'CORE' });
    const row = await edited('users', 'core', { active: 0 });
    await faculty.store.push(row, row.rev);
    const elsewhere = await organiser('asoo', { role: 'ASOO_CORE' });
    await setDoc(sessionOf(elsewhere), { dev: 5, name: 'Another phone' });
    const old = await organiser('coach', { role: 'COACH', sportIds: ['football'] });
    await setDoc(sessionOf(old), { dev: 5, name: 'Another phone' });
    for (const d of [await visitor(), off, elsewhere, old]) {
      await allRefused(d, actions);
    }
  }, 60_000);

  test('when Faculty says so, a Core manages no Branch CRs', async () => {
    const row = await edited('settings', 'core_can_appoint_captains', { value: 0 });
    await faculty.store.push(row, row.rev);
    const c = await core();
    for (const make of [user('u2', 'CAPTAIN', 'cs'), of('users', 'cr', { active: 0 })]) {
      const sent = await make();
      await refused(c.store.push(sent, sent.rev));
    }
    const sent = await user('u1', 'ASOO_CORE')();
    await c.store.push(sent, sent.rev);
  });

  test('an online login is linked only by whoever manages that role', async () => {
    const link = (d: Device, uid: string, userId: string) =>
      setDoc(doc(d.firestore, `festivals/main/links/${uid}`), { userId });
    const no = (attempt: Promise<unknown>) =>
      expect(attempt).rejects.toMatchObject({ code: 'permission-denied' });
    const c = await core();
    await link(c, 'free-1', 'asoo');
    await link(c, 'free-2', 'cr');
    await no(link(c, 'free-3', 'coach'));
    await no(link(c, 'free-3', 'faculty'));
    await no(link(c, 'free-3', 'nobody'));
    await no(link(c, c.uid, 'asoo'));
    for (const d of [await organiser('asoo', SCOPES.asoo), await organiser('coach', SCOPES.coach),
      await organiser('cr', SCOPES.cr)]) {
      await no(link(d, 'free-4', 'cr'));
      await no(link(d, d.uid, 'faculty'));
    }
    await link(faculty, 'free-5', 'faculty');
  });
});

describe('one device per account', () => {
  test('an account on a second device stops the first one, whose logout changes nothing', async () => {
    const first = await core();
    // The second device signs in to the same account and takes over.
    const second = first.id + 1;
    await setDoc(sessionOf(first), { dev: second, name: 'Second (web test)' });
    score(first.db, 'core', 'live', 8, 8);
    await first.sync.sync();
    expect(scoreOf(first.db, 'live')).toBe('1 - 0');
    expect(first.sync.takeNotices().join()).toContain('not allowed');

    expect(await releaseSession(first.firestore, sessionOf(first), first.id)).toBe(false);
    expect(await keepSession(first.firestore, sessionOf(first), first.id, 'x')).toBe(false);
    expect((await getDoc(sessionOf(first))).data()!.dev).toBe(second);
    expect(await releaseSession(first.firestore, sessionOf(first), second)).toBe(true);
    expect(await keepSession(first.firestore, sessionOf(first), first.id, 'x')).toBe(true);
  });

  test('an Android device number, too large for a browser, is never taken for this one', async () => {
    const d = await core();
    const android = `http://${HOST}:8080/v1/projects/${PROJECT}/databases/(default)/documents/`
      + `festivals/main/sessions/${d.uid}`;
    const answer = await fetch(android, {
      method: 'PATCH', headers: { Authorization: 'Bearer owner' },
      body: JSON.stringify({ fields: { dev: { integerValue: '4611686018427387123' } } }),
    });
    expect(answer.ok).toBe(true);
    expect(await keepSession(d.firestore, sessionOf(d), d.id, 'x')).toBe(false);
    expect(await releaseSession(d.firestore, sessionOf(d), d.id)).toBe(false);
  });
});
