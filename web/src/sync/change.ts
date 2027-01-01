import { NEVER_STORED, type Row, type TableName, type Value } from '../data/schema';

/**
 * How much of a row a copy holds. A device that has more never replaces it with less.
 *   0  reduced further, for visitors (see visitorView.ts)
 *   1  the public copy of a registration or an account: no phone number, no email
 *   2  the complete row
 */
export type Level = 0 | 1 | 2;

/** One row of one table on its way to or from the server: its values, or its removal. */
export interface Change {
  table: TableName;
  key: string;
  deleted: boolean;
  /** Empty for a removal. */
  values: Row;
  /** The server's revision of the row; 0 while it has not reached the server. */
  rev: number;
  level: Level;
  /** The branch and sport of the row, or "": the server's rules look at them. */
  branch: string;
  sport: string;
}

export function change(table: TableName, key: string, values: Row | null,
  more: Partial<Change> = {}): Change {
  return {
    table, key, deleted: values === null, values: values ?? {}, rev: 0, level: 2, branch: '',
    sport: '', ...more,
  };
}

/** True when both say the same about the same row, whatever their revisions. */
export function sameContent(a: Change, b: Change): boolean {
  if (a.table !== b.table || a.key !== b.key || a.deleted !== b.deleted) {
    return false;
  }
  const names = Object.keys(a.values);
  return names.length === Object.keys(b.values).length
    && names.every((name) => name in b.values && a.values[name] === b.values[name]);
}

/** Takes only what can be a column from data that came from outside. */
export function readValues(stored: unknown): Row {
  const values: Record<string, Value> = {};
  if (stored && typeof stored === 'object') {
    for (const [name, value] of Object.entries(stored)) {
      if (!NEVER_STORED.includes(name)
          && (value === null || typeof value === 'string' || typeof value === 'number')) {
        values[name] = value;
      }
    }
  }
  return values;
}
