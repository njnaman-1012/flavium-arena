import { beforeEach, describe, expect, test } from 'vitest';
import { LocalDb, NotYetError } from '../src/data/localDb';
import { TABLES } from '../src/data/schema';
import { change } from '../src/sync/change';
import { Unavailable } from '../src/sync/remoteStore';
import { SyncEngine } from '../src/sync/syncEngine';
import { deviceId } from '../src/sync/device';
import { FakeRemote } from './fakeRemote';
import { addFestival, newId, score, scoreOf } from './festival';

// SyncInstrumentedTest.java, rewritten: two devices and one server in memory. The names of
// the tests are the ones used there.

let server: FakeRemote;
let a: LocalDb, b: LocalDb;
let syncA: SyncEngine, syncB: SyncEngine;

async function device(): Promise<[LocalDb, SyncEngine]> {
  const db = new LocalDb();
  const engine = new SyncEngine(db, server);
  expect(await engine.connect()).toBe(true);
  return [db, engine];
}

beforeEach(async () => {
  server = new FakeRemote();
  [a, syncA] = await device();
  addFestival(a);
  await syncA.pushPending();
  [b, syncB] = await device();
});

const aToB = async () => { await syncA.pushPending(); await syncB.pull(); };
const bToA = async () => { await syncB.pushPending(); await syncA.pull(); };

function expectSame(x: LocalDb, y: LocalDb): void {
  for (const table of TABLES) {
    const byKey = (db: LocalDb) => new Map(db.all(table).map((row) => [JSON.stringify(row), 1]));
    expect(byKey(x), table).toEqual(byKey(y));
  }
}

describe('starting up', () => {
  test('a fresh device receives the whole festival', () => {
    expectSame(a, b);
    expect(b.count('registrations')).toBe(6);
    expect(a.pendingCount()).toBe(0);
    expect(b.pendingCount()).toBe(0);
  });

  test('passwords never reach a device or the server', async () => {
    // Even a server that held one could not get it onto this device.
    const user = { ...a.get('users', 'core')!, password_hash: 'x' };
    expect(() => b.update('users', 'core', user)).toThrow();
    expect(() => b.insert('users', { ...user, id: 'u2', email: 'u2@flavium.test' })).toThrow();
    for (const row of server.all()) {
      expect(Object.keys(row.values)).not.toContain('password_hash');
      expect(Object.keys(row.values)).not.toContain('salt');
    }
  });

  test('nothing is queued while synchronisation is off', () => {
    const alone = new LocalDb();
    addFestival(alone);
    expect(alone.pendingCount()).toBe(0);
  });

  test('a new installation connects by itself, and only to a complete festival', async () => {
    const empty = new FakeRemote();
    empty.isReady = false;
    const db = new LocalDb();
    const engine = new SyncEngine(db, empty);
    expect(await engine.connect()).toBe(false);
    expect(engine.isConnected()).toBe(false);
    empty.isReady = true;
    expect(await engine.connect()).toBe(true);
    const asked = empty.asked;
    expect(await engine.connect()).toBe(true);
    expect(empty.asked, 'connecting again reads nothing').toBe(asked);
  });

  test('a connection lost while joining leaves the device as it was', async () => {
    const db = new LocalDb();
    const engine = new SyncEngine(db, server);
    server.offline = true;
    await expect(engine.connect()).rejects.toBeInstanceOf(Unavailable);
    expect(engine.isConnected()).toBe(false);
    server.offline = false;
    expect(await engine.connect()).toBe(true);
    expectSame(a, db);
  });

  test('an interrupted exchange continues without sending anything twice', async () => {
    for (let i = 0; i < 20; i++) {
      a.insert('branches', { id: `b${i}`, name: `Branch ${i}` });
    }
    const before = server.accepted;
    server.dropAfter = before + 12;
    await expect(syncA.pushPending()).rejects.toBeInstanceOf(Unavailable);
    expect(a.pendingCount()).toBe(8);
    server.dropAfter = Infinity;
    await syncA.pushPending();
    expect(server.accepted - before).toBe(20);
    expect(a.pendingCount()).toBe(0);
  });

  test('the device number fits into a browser number', () => {
    const numbers = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const db = new LocalDb();
      const id = deviceId(db);
      expect(Number.isSafeInteger(id) && id > 0).toBe(true);
      expect(deviceId(db)).toBe(id);
      numbers.add(id);
    }
    expect(numbers.size).toBe(200);
  });
});

describe('changes travel both ways', () => {
  test('status reports what happened', async () => {
    score(a, 'asoo', 'live', 6, 2);
    expect(syncA.status().pending).toBe(2);
    expect(await syncA.sync()).toBe(true);
    expect(syncA.status()).toMatchObject({ pending: 0, lastError: '' });
    expect(syncA.status().lastSync).toBeGreaterThan(0);
    let told = 0;
    b.subscribe(() => told++);
    expect(await syncB.sync()).toBe(true);
    expect(told).toBeGreaterThan(0);
    expect(syncB.status().pending, 'receiving is not a local edit').toBe(0);

    server.offline = true;
    score(a, 'asoo', 'live', 7, 2);
    expect(await syncA.sync()).toBe(false);
    expect(syncA.status()).toMatchObject({ pending: 2, lastError: 'No connection.' });
    server.offline = false;
    expect(await syncA.sync()).toBe(true);
    expect(syncA.status().lastError).toBe('');
  });

  test('a score updated on one device appears on the other with its history', async () => {
    score(a, 'asoo', 'live', 3, 1);
    await aToB();
    expect(scoreOf(b, 'live')).toBe('3 - 1');
    expect(b.get('matches', 'live')!.version).toBe(2);
    score(b, 'core', 'live', 3, 1, { status: 'COMPLETED', is_final: 1 });
    await bToA();
    expect(a.get('matches', 'live')!.is_final).toBe(1);
    expectSame(a, b);
    expect([...syncA.takeNotices(), ...syncB.takeNotices()]).toEqual([]);
  });

  test('a registration made on one device appears on the other, and its approval comes back', async () => {
    b.insert('registrations', { id: 'r', category_id: 'sevens', name: 'New Team', branch_id: 'cs',
      status: 'PENDING', created_at: 1 });
    await bToA();
    expect(a.get('registrations', 'r')!.status).toBe('PENDING');
    a.update('registrations', 'r', { status: 'APPROVED' });
    await aToB();
    expect(b.get('registrations', 'r')!.status).toBe('APPROVED');
  });

  test('removing an event removes it and its entrants everywhere', async () => {
    a.delete('event_rounds', 'race');
    await aToB();
    expect(b.get('event_rounds', 'race')).toBeUndefined();
    expect(b.count('event_entries')).toBe(0);
    expectSame(a, b);
  });

  test('columns this version does not know are kept and sent back', async () => {
    const branch = server.all().find((row) => row.key === 'it')!;
    await server.push({ ...branch, values: { ...branch.values, motto: 'later version' } }, branch.rev);
    await syncA.pull();
    a.update('branches', 'it', { code: 'INFT' });
    await aToB();
    expect(b.get('branches', 'it')).toMatchObject({ code: 'INFT', motto: 'later version' });
  });
});

describe('no connection', () => {
  test('changes made without a connection wait and are sent once', async () => {
    server.offline = true;
    score(a, 'asoo', 'live', 2, 0);
    score(a, 'asoo', 'live', 2, 1);
    await expect(syncA.pushPending()).rejects.toBeInstanceOf(Unavailable);
    expect(scoreOf(a, 'live')).toBe('2 - 1');
    server.offline = false;
    const before = server.accepted;
    await aToB();
    expect(scoreOf(b, 'live')).toBe('2 - 1');
    expect(server.accepted - before, 'the match travels once, with two history lines').toBe(3);
    expect(await syncA.pushPending()).toBe(0);
    expect(server.accepted - before).toBe(3);
  });

  test('an answer lost on the way does not create a conflict', async () => {
    score(a, 'asoo', 'live', 4, 4);
    server.duringPush = () => { throw new Unavailable('The answer was lost.'); };
    await expect(syncA.pushPending()).rejects.toBeInstanceOf(Unavailable);
    server.duringPush = () => {};
    expect(a.pendingCount()).toBe(2);
    const before = server.accepted;
    await syncA.pushPending();
    expect(a.pendingCount()).toBe(0);
    expect(server.accepted - before, 'only the history line was still missing').toBe(1);
    expect(syncA.takeNotices()).toEqual([]);
    await syncB.pull();
    expect(scoreOf(b, 'live')).toBe('4 - 4');
  });

  test('a row added and removed again before it was sent is never mentioned', async () => {
    a.insert('sports', { id: 'x', name: 'Mistake' });
    a.delete('sports', 'x');
    const before = server.accepted;
    await syncA.sync();
    expect(server.accepted).toBe(before);
    expect(a.pendingCount()).toBe(0);
    expect(syncA.takeNotices()).toEqual([]);
  });

  test('a change made while the previous one is being sent is not lost', async () => {
    score(a, 'asoo', 'live', 2, 0);
    let once = true;
    server.duringPush = () => {
      if (once) {
        once = false;
        score(a, 'asoo', 'live', 3, 0);
      }
    };
    await syncA.pushPending();
    expect(scoreOf(a, 'live')).toBe('3 - 0');
    expect(a.pendingCount()).toBeGreaterThan(0);
    await aToB();
    expect(scoreOf(b, 'live')).toBe('3 - 0');
    expect(syncA.takeNotices()).toEqual([]);
  });
});

describe('two people at once', () => {
  test('when two devices change the same match the first wins and the second is told', async () => {
    score(a, 'asoo', 'live', 5, 0);
    const lost = score(b, 'core', 'live', 0, 5);
    b.delete('match_events', 'goal-1');
    await syncA.pushPending();
    await syncB.pushPending();
    expect(scoreOf(b, 'live')).toBe('5 - 0');
    expect(syncB.takeNotices().join()).toContain('someone else changed it first');
    expect(b.get('score_audit', lost), 'no history of a score that never was').toBeUndefined();
    expect(b.get('match_events', 'goal-1'), 'the goal removed with it is back').toBeDefined();
    expect(server.all().some((row) => row.key === lost)).toBe(false);
    await syncA.pull();
    await syncB.pull();
    expectSame(a, b);
    expect(b.pendingCount()).toBe(0);
  });

  test('an old copy cannot overwrite newer server data', async () => {
    score(b, 'core', 'live', 9, 9);
    score(a, 'asoo', 'live', 1, 0);
    await syncA.pushPending();
    score(a, 'asoo', 'live', 2, 0);
    await syncA.pushPending();
    await syncB.pull();
    expect(scoreOf(b, 'live')).toBe('2 - 0');
    expect(syncB.takeNotices().join()).toContain('replaced by a newer version');
    await bToA();
    expect(scoreOf(a, 'live')).toBe('2 - 0');
    expectSame(a, b);
  });

  test('the same change made on both devices is no conflict', async () => {
    a.update('branches', 'it', { code: 'INFT' });
    b.update('branches', 'it', { code: 'INFT' });
    await syncA.pushPending();
    await syncB.sync();
    expect(b.pendingCount()).toBe(0);
    expect(syncB.takeNotices()).toEqual([]);
  });

  test('a change the server refuses is undone locally, with everything new that needs it', async () => {
    server.refuses = (row) => row.table === 'sports';
    b.insert('sports', { id: 'kabaddi', name: 'Kabaddi' });
    b.insert('categories', { id: 'kabaddi-men', sport_id: 'kabaddi', name: 'Men', type: 'TEAM',
      min_size: 7, max_size: 12, format: 'LEAGUE', pts_win: 2, pts_draw: 1, pts_loss: 0 });
    b.update('branches', 'it', { code: 'INFT' });
    await syncB.pushPending();
    expect(b.get('sports', 'kabaddi')).toBeUndefined();
    expect(b.get('categories', 'kabaddi-men')).toBeUndefined();
    expect(b.pendingCount()).toBe(0);
    expect(syncB.takeNotices().join()).toContain('not allowed');
    await syncA.pull();
    expect(a.get('branches', 'it')!.code, 'the rest went through').toBe('INFT');
  });
});

describe('official results, as the tightened rules will protect them', () => {
  const CHILDREN = ['match_periods', 'match_events', 'score_audit'];

  beforeEach(() => {
    // The server refuses to remove an official fixture or anything of it.
    server.refuses = (row, current) => {
      const match = row.table === 'matches' ? current
        : CHILDREN.includes(row.table) && row.deleted
          ? server.all().find((m) => m.table === 'matches' && m.key === current?.values.match_id)
          : undefined;
      return row.deleted && match?.values.is_final === 1;
    };
  });

  test('a removal waits until the reopening has reached the server', async () => {
    server.offline = true;
    expect(() => a.delete('matches', 'done')).toThrow(NotYetError);
    a.update('matches', 'done', { is_final: 0 });
    expect(() => a.delete('matches', 'done')).toThrow(/Try again when you are online/);
    expect(a.get('match_periods', 'done-1'), 'nothing was half removed').toBeDefined();
    server.offline = false;
    await syncA.sync();
    a.delete('matches', 'done');
    await aToB();
    expect(b.get('matches', 'done')).toBeUndefined();
    expect(syncA.takeNotices()).toEqual([]);
    expectSame(a, b);
  });

  test('a goal removed before the result became official is removed for everyone', async () => {
    a.delete('match_events', 'goal-1');
    score(a, 'core', 'live', 0, 0, { status: 'COMPLETED', is_final: 1 });
    await aToB();
    expect(syncA.takeNotices()).toEqual([]);
    expect(b.get('match_events', 'goal-1')).toBeUndefined();
    expect(b.get('matches', 'live')!.is_final).toBe(1);
  });

  test('a refused removal comes back with its match and does not hold up the queue', async () => {
    // B removes a fixture while A makes it official. B has not heard of it.
    b.delete('matches', 'live');
    b.update('branches', 'it', { code: 'INFT' });
    score(a, 'core', 'live', 1, 0, { status: 'COMPLETED', is_final: 1 });
    await syncA.pushPending();
    await syncB.pushPending();
    expect(b.pendingCount()).toBe(0);
    expect(b.get('matches', 'live')!.is_final).toBe(1);
    expect(b.get('match_periods', 'live-1')).toBeDefined();
    expect(b.get('match_events', 'goal-1')).toBeDefined();
    await syncA.pull();
    await syncB.pull();
    expectSame(a, b);
    expect(a.get('branches', 'it')!.code).toBe('INFT');
  });
});

describe('changes that arrive in an unlucky order', () => {
  const line = () => change('score_audit', newId(), null);
  const twoSources = () => { server.sources = () => ['public', 'private']; };

  test('a history line that comes before its match waits for it, also over a restart', async () => {
    twoSources();
    const match = { ...a.get('matches', 'live')!, id: 'm2' };
    const audit = { id: 'h2', match_id: 'm2', changed_by: 'core', changed_at: 1, action: 'X' };
    const early = change('score_audit', 'h2', audit, { rev: 900 });
    await syncB.apply({ source: 'private', upTo: 950, changes: [early] });
    expect(b.get('score_audit', 'h2')).toBeUndefined();
    expect(syncB.takeNotices()).toEqual([]);
    expect(syncB.cursor('private'), 'asked again after a restart').toBe(899);
    await syncB.apply({ source: 'public', upTo: 899,
      changes: [change('matches', 'm2', match, { rev: 899 })] });
    expect(b.get('score_audit', 'h2')).toBeDefined();
    await syncB.apply({ source: 'private', upTo: 950, changes: [] });
    expect(syncB.cursor('private')).toBe(950);
  });

  test('one source never makes the app skip what another has not delivered', async () => {
    twoSources();
    await syncB.apply({ source: 'private', upTo: 1000, changes: [line()] });
    expect([syncB.cursor('public'), syncB.cursor('private')]).toEqual([0, 1000]);
  });

  test('a row whose parent never comes is given up with a message', async () => {
    const audit = { id: 'h3', match_id: 'nowhere', changed_by: 'core', changed_at: 1, action: 'X' };
    await server.push(change('score_audit', 'h3', audit), 0);
    await syncB.pull();
    expect(syncB.takeNotices()).toEqual([]);
    await syncB.pull();
    expect(syncB.takeNotices().join()).toContain('is not shown here');
    const cursor = syncB.cursor('all');
    await syncB.pull();
    expect(syncB.takeNotices()).toEqual([]);
    expect(syncB.cursor('all')).toBe(cursor);
  });

  test('a row with impossible values is left out and nothing else is disturbed', async () => {
    await server.push(change('sports', 'bad', { id: 'bad', name: null, description: '' }), 0);
    await server.push(change('sports', 'same', { id: 'same', name: 'FOOTBALL', description: '' }), 0);
    await server.push(change('sports', 'good', { id: 'good', name: 'Chess', description: '' }), 0);
    await syncB.pull();
    expect(b.get('sports', 'bad')).toBeUndefined();
    expect(b.get('sports', 'same')).toBeUndefined();
    expect(b.get('sports', 'good')).toBeDefined();
    expect(syncB.takeNotices()).toHaveLength(1);
  });
});

describe('another person on the same device', () => {
  test('replacing with the view of the server waits for unsent changes', async () => {
    score(b, 'core', 'live', 8, 8);
    expect(await syncB.replaceWithServerView()).toBe(false);
    expect(scoreOf(b, 'live')).toBe('8 - 8');
    await syncB.sync();
    expect(await syncB.replaceWithServerView()).toBe(true);
    expectSame(b, b);
    score(b, 'core', 'live', 8, 9);
    expect(b.pendingCount(), 'changes are still noticed afterwards').toBe(2);
  });
});
