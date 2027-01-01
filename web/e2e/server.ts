import { LocalDb } from '../src/data/localDb';
import { SCHEMA, TABLES, type Row } from '../src/data/schema';
import { change, type Change } from '../src/sync/change';
import { publicCopy } from '../src/sync/publicView';
import { addFestival } from '../tests/festival';

// Fills the Firestore emulator of this computer with invented data, as its owner. The rules
// are tested in tests/firestore.test.ts; here the question is what a phone shows.

// The debug build of Android asks the emulator for the project it was built with.
const ROOT = `projects/${process.env.EMULATED_PROJECT ?? 'demo-flavium'}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };
let rev = 0;

type Field = Record<string, unknown>;
const field = (value: unknown): Field => {
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (typeof value === 'object') {
    return { mapValue: { fields: fields(value as Record<string, unknown>) } };
  }
  return { stringValue: String(value) };
};
const fields = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, field(value)]));

/** Writes rows the way an organiser's device would, each with the next revision. */
export async function write(rows: Change[]): Promise<void> {
  const updates = rows.map((row) => ({ ...row, rev: ++rev })).flatMap((row) => {
    const document = (r: Change) => fields({
      t: r.table, k: r.key, v: r.values, rev: r.rev, del: r.deleted, br: r.branch, sp: r.sport,
      dev: 1, by: 'owner',
    });
    const copy = publicCopy(row);
    return [
      { name: `${ROOT}/festivals/main/priv/${row.table}:${row.key}`, fields: document(row) },
      ...(copy ? [{ name: `${ROOT}/festivals/main/pub/${row.table}:${row.key}`, fields: document(copy) }] : []),
    ];
  });
  updates.push({ name: `${ROOT}/festivals/main`,
    fields: fields({ owner: 1, ownerUid: 'owner', ready: true, rev }) });
  const answer = await fetch(`http://127.0.0.1:8080/v1/${ROOT}:commit`, {
    method: 'POST', headers: OWNER, body: JSON.stringify({ writes: updates.map((update) => ({ update })) }),
  });
  if (!answer.ok) {
    throw new Error(await answer.text());
  }
}

export async function startFestival(fill = addFestival): Promise<void> {
  await fetch(`http://127.0.0.1:8080/emulator/v1/${ROOT}`, { method: 'DELETE', headers: OWNER });
  rev = 0;
  const db = new LocalDb();
  fill(db);
  await write(TABLES.flatMap((table) => db.all(table).map((row) =>
    change(table, SCHEMA[table].key.map((k) => row[k]).join('|'), row))));
}

export const sport = (id: string, name: string): Change =>
  change('sports', id, { id, name, description: '', template_key: 'custom' } satisfies Row);
