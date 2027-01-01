import 'fake-indexeddb/auto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Disk } from '../src/data/disk';
import { ConstraintError, LocalDb, NotYetError } from '../src/data/localDb';
import { TABLES } from '../src/data/schema';
import { SyncEngine } from '../src/sync/syncEngine';
import { FakeRemote } from './fakeRemote';
import { addFestival, score, scoreOf } from './festival';

const festival = () => {
  const db = new LocalDb();
  addFestival(db);
  return db;
};

describe('the rules of the Android database', () => {
  test.each([
    ['a second sport of one name', { name: 'FOOTBALL' }, 'sports', 'badminton'],
    ['a category of a sport that does not exist', { sport_id: 'x' }, 'categories', 'sevens'],
    ['an unknown status', { status: 'MAYBE' }, 'registrations', 'team-it'],
    ['a team against itself', { team_b_id: 'team-it' }, 'matches', 'live'],
    ['a second set with one number', { match_id: 'live' }, 'match_periods', 'done-1'],
    ['text instead of a number', { score_a: '3' }, 'matches', 'live'],
    ['a broken number', { score_a: 1.5 }, 'matches', 'live'],
    ['a missing name', { name: null }, 'sports', 'football'],
    ['a role that does not exist', { role: 'OWNER' }, 'users', 'core'],
    ['a second active CR of a branch', { role: 'CAPTAIN', branch_id: 'it' }, 'users', 'core'],
  ] as const)('refuses %s', (_, values, table, key) => {
    const db = festival();
    const before = db.get(table, key);
    expect(() => db.update(table, key, values)).toThrow(ConstraintError);
    expect(db.get(table, key)).toBe(before);
  });

  test('a row that is still used cannot be removed; what belongs to it goes with it', () => {
    const db = festival();
    expect(() => db.delete('registrations', 'team-it')).toThrow(ConstraintError);
    expect(() => db.delete('sports', 'football')).toThrow(ConstraintError);
    expect(db.get('coach_sports', 'coach|football'), 'nothing was half removed').toBeDefined();
    db.delete('matches', 'live');
    expect(db.get('match_periods', 'live-1')).toBeUndefined();
    expect(db.get('score_audit', 'audit-1')).toBeUndefined();
  });

  test('a name is free again after it was changed or removed', () => {
    const db = festival();
    db.update('sports', 'football', { name: 'Soccer' });
    db.insert('sports', { id: 'f2', name: 'football' });
    db.delete('sports', 'f2');
    db.update('sports', 'football', { name: 'Football' });
  });
});

describe('all or nothing', () => {
  test('a failure undoes every step, the queue included', () => {
    const db = festival();
    db.setCapturing(true);
    const version = db.version();
    expect(() => db.transaction(() => {
      score(db, 'core', 'live', 7, 7);
      db.insert('sports', { id: 'n', name: 'New' });
      db.insert('sports', { id: 'n2', name: 'new' });
    })).toThrow(ConstraintError);
    expect(scoreOf(db, 'live')).toBe('1 - 0');
    expect(db.pendingCount()).toBe(0);
    expect(db.version()).toBe(version);
    db.insert('sports', { id: 'n3', name: 'New' });
  });

  test('a failure inside that is handled undoes only its own steps, also on the disk', async () => {
    const db = await LocalDb.open('inner');
    db.transaction(() => {
      db.insert('sports', { id: 'a', name: 'A' });
      try {
        db.transaction(() => {
          db.update('sports', 'a', { name: 'B' });
          db.insert('sports', { id: 'b', name: 'b' });
        });
      } catch { /* expected */ }
    });
    await db.close();
    const again = await LocalDb.open('inner');
    expect(again.all('sports').map((s) => s.name)).toEqual(['A']);
  });
});

describe('between two runs of the app', () => {
  afterEach(() => vi.restoreAllMocks());

  test('rows, waiting changes and the connection are still there', async () => {
    const server = new FakeRemote();
    const db = await LocalDb.open('runs');
    const engine = new SyncEngine(db, server);
    await engine.connect();
    addFestival(db);
    await engine.sync();
    server.offline = true;
    score(db, 'asoo', 'live', 5, 5);
    db.delete('match_events', 'goal-1');
    await db.close();

    const again = await LocalDb.open('runs');
    for (const table of TABLES) {
      expect(again.all(table).length, table).toBe(db.all(table).length);
    }
    expect(scoreOf(again, 'live')).toBe('5 - 5');
    expect(again.pendingCount()).toBe(3);
    server.offline = false;
    const engineAgain = new SyncEngine(again, server);
    expect(engineAgain.isConnected()).toBe(true);
    expect(await engineAgain.sync()).toBe(true);
    expect(engineAgain.takeNotices()).toEqual([]);
    expect(server.all().find((r) => r.key === 'goal-1')!.deleted).toBe(true);
  });

  test('quick changes are stored together, and every moment that is stored fits together', async () => {
    const db = await LocalDb.open('quick');
    db.setCapturing(true);
    await db.saved();
    const write = vi.spyOn(Disk.prototype, 'write');
    for (let i = 0; i < 50; i++) {
      db.insert('sports', { id: `s${i}`, name: `Sport ${i}` });
    }
    await db.saved();
    expect(write.mock.calls.length).toBeLessThan(5);
    for (const [parts] of write.mock.calls) {
      // Never a row without its line in the queue: it would not be sent after a crash.
      expect(parts.get('rows:sports')!.length).toBe(parts.get('outbox')!.length);
    }
    await db.close();
    expect((await LocalDb.open('quick')).pendingCount()).toBe(50);
  });

  test('a lost connection to the storage is opened again', async () => {
    const db = await LocalDb.open('lost');
    // What iOS does in the background: the connection is simply gone.
    (db as unknown as { disk: Disk }).disk.close();
    db.insert('sports', { id: 'a', name: 'A' });
    await db.saved();
    await db.close();
    expect((await LocalDb.open('lost')).count('sports')).toBe(1);
  });

  test('a full device is reported and nothing is pretended afterwards', async () => {
    const db = await LocalDb.open('full');
    vi.spyOn(Disk.prototype, 'write').mockRejectedValue(new Error('QuotaExceededError'));
    db.insert('sports', { id: 'a', name: 'A' });
    await expect(db.saved()).rejects.toBeInstanceOf(NotYetError);
    expect(() => db.insert('sports', { id: 'b', name: 'B' })).toThrow(/Free some space/);
  });

  test('a tab that gave the data away cannot change it any more', async () => {
    const db = await LocalDb.open('given');
    await db.close();
    expect(() => db.insert('sports', { id: 'a', name: 'A' })).toThrow(/another tab/);
  });
});
