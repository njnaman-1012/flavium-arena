import { LocalDb } from '../src/data/localDb';
import { SCHEMA, TABLES, type Row, type TableName } from '../src/data/schema';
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
  // The phones write too, so the server knows the newest revision.
  const main = await fetch(`http://127.0.0.1:8080/v1/${ROOT}/festivals/main`, { headers: OWNER });
  if (main.ok) {
    rev = Number((await main.json() as { fields: { rev: { integerValue: string } } }).fields.rev.integerValue);
  }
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

/** The sport a row belongs to: the rules compare it. */
function sportOf(db: LocalDb, table: TableName, row: Row): string {
  const up = { categories: null, registrations: ['categories', 'category_id'], matches: ['categories', 'category_id'],
    event_rounds: ['categories', 'category_id'], match_periods: ['matches', 'match_id'],
    match_events: ['matches', 'match_id'], score_audit: ['matches', 'match_id'],
    event_entries: ['event_rounds', 'round_id'], event_audit: ['event_rounds', 'round_id'],
    event_attempts: ['event_entries', 'entry_id'] }[table as string] as [TableName, string] | null | undefined;
  return up === undefined ? '' : up === null ? String(row.sport_id)
    : sportOf(db, up[0], db.get(up[0], String(row[up[1]]))!);
}

export async function startFestival(fill = addFestival): Promise<void> {
  await fetch(`http://127.0.0.1:8080/emulator/v1/${ROOT}`, { method: 'DELETE', headers: OWNER });
  rev = 0;
  const db = new LocalDb();
  fill(db);
  await write(TABLES.flatMap((table) => db.all(table).map((row) =>
    change(table, SCHEMA[table].key.map((k) => row[k]).join('|'), row, {
      branch: ['registrations', 'users'].includes(table) ? String(row.branch_id ?? '') : '',
      sport: sportOf(db, table, row),
    }))));
}

export const sport = (id: string, name: string): Change =>
  change('sports', id, { id, name, description: '', template_key: 'custom' } satisfies Row);

// ------------------------------------------------------------------ people who log in

// The Auth emulator has one project only, whichever one the rows are in.
const PROJECT = 'demo-flavium';
const AUTH = 'http://127.0.0.1:9099';
/** Made up for this run only. */
export const PASSWORD = `test-${crypto.randomUUID()}1`;
/** The accounts of addFestival(), and the card of the login screen that each uses. */
export const PEOPLE = {
  faculty: 'Faculty', core: 'Core', asoo: 'Asoo Core', coach: 'Coach', cr: 'Branch CR',
} as const;
export type Person = keyof typeof PEOPLE;
export const emailOf = (who: string): string => `${who}@flavium.test`;
const uids = new Map<string, string>();

async function auth(path: string, method: string, body?: object): Promise<Record<string, unknown>> {
  const answer = await fetch(`${AUTH}${path}`, {
    method, headers: { ...OWNER, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  if (!answer.ok) {
    throw new Error(await answer.text());
  }
  return await answer.json() as Record<string, unknown>;
}

async function document(path: string, values: Record<string, unknown> | null): Promise<void> {
  const answer = await fetch(`http://127.0.0.1:8080/v1/${ROOT}/festivals/main/${path}`, {
    method: values ? 'PATCH' : 'DELETE', headers: OWNER,
    body: values && JSON.stringify({ fields: fields(values) }),
  });
  if (!answer.ok) {
    throw new Error(await answer.text());
  }
}

/** A festival, and an online login for each of its accounts. */
export async function startWithPeople(people: string[] = Object.keys(PEOPLE), fill = addFestival):
Promise<void> {
  await startFestival(fill);
  await auth(`/emulator/v1/projects/${PROJECT}/accounts`, 'DELETE');
  uids.clear();
  await Promise.all(people.map(async (who) => {
    const { localId } = await auth('/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', 'POST',
      { email: emailOf(who), password: PASSWORD, returnSecureToken: true });
    uids.set(who, String(localId));
    await document(`links/${String(localId)}`, { userId: who });
  }));
}

/** Another device signs in: it writes its own name in the session record. */
export const signInElsewhere = (who: string): Promise<void> =>
  document(`sessions/${uids.get(who)!}`, { dev: 987654, name: 'Another phone' });

/** What Faculty or Google can do to the login itself. */
export const changeLogin = (who: string, change: { disableUser: boolean } | { password: string } | 'delete'): Promise<unknown> =>
  (change === 'delete'
    ? auth(`/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:delete`, 'POST',
      { localId: uids.get(who) })
    : auth(`/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, 'POST',
      { localId: uids.get(who), ...change }));

/** Changes one row as another organiser's device would. */
export async function changeRow(table: TableName, key: string, values: Row): Promise<void> {
  const row = (await stored(table, key))! as Row;
  await write([change(table, key, { ...row, ...values }, { branch:
    ['registrations', 'users'].includes(table) ? String(row.branch_id ?? '') : '' })]);
}

/** One row as the server has it, or null. */
export async function stored(table: string, key: string): Promise<Record<string, unknown> | null> {
  const part = /^(registrations|users|coach_sports|.*_audit)$/.test(table) ? 'priv' : 'pub';
  const answer = await fetch(
    `http://127.0.0.1:8080/v1/${ROOT}/festivals/main/${part}/${table}:${encodeURIComponent(key)}`, { headers: OWNER });
  if (answer.status === 404) {
    return null;
  }
  const { fields: f } = await answer.json() as { fields: Record<string, Field> };
  if (f.del?.booleanValue) {
    return null;
  }
  const values = (f.v?.mapValue as { fields: Record<string, Field> }).fields;
  return Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const [kind, inside] = Object.entries(value)[0]!;
    return [name, kind === 'integerValue' ? Number(inside) : inside];
  }));
}
