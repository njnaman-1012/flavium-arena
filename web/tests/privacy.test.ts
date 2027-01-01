import { describe, expect, test } from 'vitest';
import { LocalDb } from '../src/data/localDb';
import { SCHEMA, TABLES } from '../src/data/schema';
import { change, readValues, type Change } from '../src/sync/change';
import { publicCopy } from '../src/sync/publicView';
import { VISITOR_COLUMNS, visitorView } from '../src/sync/visitorView';
import { addFestival } from './festival';

const rows = (): Change[] => {
  const db = new LocalDb();
  addFestival(db);
  return TABLES.flatMap((table) => db.all(table).map((row) =>
    change(table, SCHEMA[table].key.map((k) => row[k]).join('|'), row, { rev: 1 })));
};

describe('what leaves the organisers', () => {
  test('the public copy has no phone, no email and nothing that is not approved', () => {
    const copies = rows().map(publicCopy).filter((row) => row !== null);
    const text = JSON.stringify(copies);
    expect(text).not.toContain('9000000001');
    expect(text).not.toContain('@flavium.test');
    expect(text).not.toContain('IT Waiting');
    expect(copies.find((row) => row.key === 'waiting')).toMatchObject({ deleted: true, branch: '' });
    expect(copies.map((row) => row.table)).not.toContain('score_audit');
    expect(copies.map((row) => row.table)).not.toContain('admin_audit');
    expect(copies.map((row) => row.table)).not.toContain('coach_sports');
  });

  test('a visitor gets exactly the fields that are listed, and no organiser at all', () => {
    const kept = rows().map(publicCopy).filter((row) => row !== null)
      .map(visitorView).filter((row) => row !== null);
    expect(new Set(kept.map((row) => row.table))).toEqual(new Set(Object.keys(VISITOR_COLUMNS)));
    const text = JSON.stringify(kept);
    for (const hidden of ['asoo', 'core', 'Parent One', '9000000001', 'hidden.invalid']) {
      expect(text, hidden).not.toContain(`"${hidden}`);
    }
    expect(text, 'the captain of a team is public').toContain('Captain One');
    // What a visitor keeps can still be stored under all rules of the database.
    const db = new LocalDb();
    db.transaction(() => kept.filter((r) => !r.deleted).forEach((r) => db.insert(r.table, r.values)));
    expect(db.get('matches', 'live')!.assigned_to).toBeNull();
  });

  test('a new column is not shown to visitors until somebody adds it on purpose', () => {
    const later = change('registrations', 'x', { id: 'x', name: 'N', members: '', birthday: 'secret' });
    expect(JSON.stringify(visitorView(later))).not.toContain('secret');
  });

  test('passwords and strange things in a document are not taken over', () => {
    expect(readValues({ id: 'u', salt: 's', password_hash: 'p', locked_until: 1, deep: { a: 1 }, ok: true }))
      .toEqual({ id: 'u' });
    expect(readValues('text')).toEqual({});
  });
});
