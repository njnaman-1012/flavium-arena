import 'fake-indexeddb/auto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Disk } from '../src/data/disk';
import { LocalDb, NotYetError } from '../src/data/localDb';
import { SyncEngine } from '../src/sync/syncEngine';
import { FakeRemote } from './fakeRemote';
import { addFestival, score, scoreOf } from './festival';

// "The app is closed" means here: from that moment nothing more reaches IndexedDB. What was
// already handed to localStorage is there. The same in a real WebKit: e2e/closing.spec.ts.

class SmallStorage {
  readonly map = new Map<string, string>();
  full = false;
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(key: string) { return this.map.get(key) ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) {
    if (this.full) {
      throw new DOMException('full', 'QuotaExceededError');
    }
    this.map.set(key, value);
  }
}

/** Closes the app: after this many more writes nothing of it reaches IndexedDB, ever. */
const closes = (db: LocalDb, after = 0) => {
  const disk = (db as unknown as { disk: Disk }).disk;
  const write = disk.write.bind(disk);
  let writes = 0;
  disk.write = (parts) => (writes++ < after ? write(parts) : new Promise(() => {}));
};
const notes = (storage: SmallStorage) => [...storage.map.keys()].filter((k) => k.includes(':note:'));

async function festival(name: string) {
  const storage = new SmallStorage();
  const server = new FakeRemote();
  const db = await LocalDb.open(name, storage);
  const engine = new SyncEngine(db, server);
  await engine.connect();
  addFestival(db);
  await engine.sync();
  await db.saved();
  return { storage, server, db, engine };
}

afterEach(() => vi.restoreAllMocks());

describe('closing the app right after a change', () => {
  test('without the note the change would be gone: this test can tell the difference', async () => {
    const db = await LocalDb.open('without', undefined);
    db.setCapturing(true);
    await db.saved();
    closes(db);
    db.insert('sports', { id: 'a', name: 'A' });
    expect((await LocalDb.open('without', undefined)).count('sports')).toBe(0);
  });

  test('a score, its history line and a removed goal are all there and are sent', async () => {
    const { storage, server, db } = await festival('score');
    closes(db);
    score(db, 'asoo', 'live', 5, 5);
    db.delete('match_events', 'goal-1');

    const again = await LocalDb.open('score', storage);
    expect(scoreOf(again, 'live')).toBe('5 - 5');
    expect(again.get('match_events', 'goal-1')).toBeUndefined();
    expect(again.pendingCount()).toBe(3);
    const engine = new SyncEngine(again, server);
    expect(await engine.sync()).toBe(true);
    expect(engine.takeNotices()).toEqual([]);
    expect(server.all().find((r) => r.key === 'live' && r.table === 'matches')!.values.score_a).toBe(5);
  });

  test('a change that was undone is not noted', async () => {
    const { storage, db } = await festival('undone');
    closes(db);
    expect(() => db.transaction(() => {
      score(db, 'asoo', 'live', 9, 9);
      throw new Error('stop');
    })).toThrow('stop');
    expect(notes(storage)).toEqual([]);
  });

  test('the notes are crossed out once the change is stored', async () => {
    const { storage, db } = await festival('tidy');
    for (let i = 0; i < 30; i++) {
      score(db, 'asoo', 'live', i, 0);
    }
    expect(notes(storage)).toHaveLength(30);
    await db.saved();
    expect(notes(storage)).toEqual([]);
  });

  test('without space the change does not happen, and the person is told', async () => {
    const { storage, db } = await festival('space');
    storage.full = true;
    expect(() => score(db, 'asoo', 'live', 8, 8)).toThrow(NotYetError);
    expect(scoreOf(db, 'live')).toBe('1 - 0');
    expect(db.pendingCount()).toBe(0);
  });

  test('a large import is not noted; it says that it is saved only when it is', async () => {
    const { storage, db } = await festival('import');
    db.transaction(() => {
      for (let i = 0; i < 5000; i++) {
        db.insert('sports', { id: `s${i}`, name: `Sport ${i}`, description: 'x'.repeat(100) });
      }
    });
    expect(notes(storage)).toEqual([]);
    await db.saved();
    expect((await LocalDb.open('import', storage)).count('sports')).toBeGreaterThan(5000);
  });

  test('an update of somebody else that was not stored yet does not turn into a clash', async () => {
    const { storage, server, db, engine } = await festival('newer');
    const other = new LocalDb();
    const otherEngine = new SyncEngine(other, server);
    await otherEngine.connect();
    score(other, 'core', 'live', 2, 0);
    await otherEngine.sync();
    closes(db);
    await engine.sync();            // received, and the app is closed before it is stored
    score(db, 'asoo', 'live', 3, 0); // based on that newer version

    const again = await LocalDb.open('newer', storage);
    const engineAgain = new SyncEngine(again, server);
    await engineAgain.sync();
    expect(engineAgain.takeNotices()).toEqual([]);
    expect(scoreOf(again, 'live')).toBe('3 - 0');
  });
});

describe('two tabs', () => {
  test('a frozen tab that wakes up cannot overwrite newer data or make changes', async () => {
    const { storage, db } = await festival('frozen');
    // The tab freezes in the middle of storing.
    let wake = () => {};
    const write = Disk.prototype.write;
    vi.spyOn(Disk.prototype, 'write').mockImplementationOnce(async function (this: Disk, parts) {
      await new Promise<void>((resolve) => { wake = resolve; });
      return write.call(this, parts);
    });
    score(db, 'asoo', 'live', 4, 0);
    await Promise.resolve();

    const second = await LocalDb.open('frozen', storage);
    expect(scoreOf(second, 'live'), 'the change of the frozen tab is taken over').toBe('4 - 0');
    score(second, 'asoo', 'live', 6, 0);
    await second.saved();

    wake();
    await expect(db.saved()).rejects.toThrow(/another tab/);
    expect(() => score(db, 'asoo', 'live', 1, 1)).toThrow(/another tab/);
    await second.close();
    expect(scoreOf(await LocalDb.open('frozen', storage), 'live')).toBe('6 - 0');
  });
});

test('300 random runs, closed at any moment: every change reaches the server once', async () => {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  let repeated = 0;
  for (let run = 0; run < 300; run++) {
    const { storage, server, db: first } = await festival(`run-${run}`);
    let db = first;
    let engine = new SyncEngine(db, server);
    let expected = '1 - 0';
    const goals = new Set<string>();
    for (let life = 0; life < 3; life++) {
      const closesAfter = random(4);
      closes(db, closesAfter);
      for (let i = 0; i <= random(5); i++) {
        if (random(3) === 0) {
          // Sometimes the server has it and the app is closed before it knows.
          await engine.sync();
        }
        const key = `g-${life}-${i}`;
        db.transaction(() => {
          score(db, 'asoo', 'live', life * 10 + i, run);
          db.insert('match_events', { ...db.get('match_events', 'goal-1')!, id: key });
        });
        goals.add(key);
        expected = `${life * 10 + i} - ${run}`;
      }
      repeated += notes(storage).length > 0 ? 1 : 0;
      db = await LocalDb.open(`run-${run}`, storage);
      engine = new SyncEngine(db, server);
      expect(scoreOf(db, 'live'), `run ${run}`).toBe(expected);
    }
    await engine.sync();
    expect(engine.takeNotices(), `run ${run}`).toEqual([]);
    expect(db.pendingCount()).toBe(0);
    const rows = server.all();
    const match = rows.find((r) => r.table === 'matches' && r.key === 'live')!.values;
    expect(`${match.score_a} - ${match.score_b}`, `run ${run}`).toBe(expected);
    for (const goal of goals) {
      expect(rows.filter((r) => r.key === goal && !r.deleted), `run ${run}`).toHaveLength(1);
    }
  }
  expect(repeated, 'the app really was closed too early many times').toBeGreaterThan(200);
});
