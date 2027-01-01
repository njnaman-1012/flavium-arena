import { LocalDb } from '../../src/data/localDb';

// A page with nothing but the real local database, to close at the worst moment. The version
// "?unsafe" works without the notes, to show that the test notices a lost change.

const unsafe = location.search === '?unsafe';
const nothing = { length: 0, key: () => null, getItem: () => null, setItem() {}, removeItem() {} };
Object.assign(window, {
  ready: (async () => {
    const db = await (unsafe ? openUnsafe() : LocalDb.open('closing'));
    if (!db.isCapturing()) {
      db.setCapturing(true);
      // A whole festival, so that storing takes as long as in the real app.
      db.withoutQueue(() => db.transaction(() => {
        for (let i = 0; i < 1000; i++) {
          db.insert('sports', { id: `s${i}`, name: `Sport ${i}`, description: 'x'.repeat(300) });
        }
      }));
    }
    await db.saved();
    Object.assign(window, { db });
    return { value: db.get('sports', 's0')!.description, waiting: db.pendingCount() };
  })(),
});

async function openUnsafe(): Promise<LocalDb> {
  const db = await LocalDb.open('closing', nothing);
  (db as unknown as { journal: null }).journal = null;
  return db;
}
