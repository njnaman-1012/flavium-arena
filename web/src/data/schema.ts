/**
 * The tables of the festival, with the same names, columns and rules as the Android
 * database (data/DbHelper.java, version 9). See docs/reference/DATABASE_SCHEMA.md.
 *
 * Columns that Android keeps to itself (password hashes, lock counters) do not exist here:
 * they never leave an Android device, and the web app refuses them from anywhere.
 */

export type Value = string | number | null;
export type Row = Readonly<Record<string, Value>>;

export interface Column {
  type: 'text' | 'int';
  nullable?: true;
  default?: Value;
  oneOf?: readonly string[];
}

export interface Reference {
  column: string;
  table: TableName;
  /** Removing the parent removes this row too. Otherwise the parent cannot be removed. */
  cascade?: true;
}

export interface Unique {
  columns: readonly string[];
  /** Columns compared without looking at upper and lower case. */
  noCase?: readonly string[];
  /** The rule holds only for these rows. */
  when?: (row: Row) => boolean;
}

export interface Table {
  key: readonly string[];
  columns: Readonly<Record<string, Column>>;
  references: readonly Reference[];
  unique: readonly Unique[];
  check?: (row: Row) => boolean;
}

/** Parents before children: changes travel in this order, removals in the opposite one. */
export const TABLES = ['branches', 'users', 'sports', 'coach_sports', 'categories',
  'registrations', 'matches', 'match_periods', 'match_events', 'score_audit', 'event_rounds',
  'event_entries', 'event_attempts', 'event_audit', 'settings', 'admin_audit'] as const;

export type TableName = (typeof TABLES)[number];

export function isTable(name: string): name is TableName {
  return (TABLES as readonly string[]).includes(name);
}

/** Never stored, whoever sends them. */
export const NEVER_STORED: readonly string[] = ['salt', 'password_hash', 'failed_logins',
  'locked_until'];

const text = (fallback?: string): Column =>
  fallback === undefined ? { type: 'text' } : { type: 'text', default: fallback };
const int = (fallback?: number): Column =>
  fallback === undefined ? { type: 'int' } : { type: 'int', default: fallback };
const textOrNull: Column = { type: 'text', nullable: true, default: null };
const intOrNull: Column = { type: 'int', nullable: true, default: null };
const choice = (...oneOf: string[]): Column => ({ type: 'text', oneOf });

const ID = ['id'] as const;
const MATCH_STATUS = choice('UPCOMING', 'LIVE', 'PAUSED', 'COMPLETED', 'POSTPONED');

export const SCHEMA: Readonly<Record<TableName, Table>> = {
  branches: {
    key: ID,
    columns: { id: text(), name: text(), code: text(''), active: int(1) },
    references: [],
    unique: [{ columns: ['name'], noCase: ['name'] }],
  },
  users: {
    key: ID,
    columns: {
      id: text(), name: text(), email: text(),
      role: choice('FACULTY', 'CORE', 'ASOO_CORE', 'COACH', 'CAPTAIN'),
      active: int(1), branch_id: textOrNull,
    },
    references: [{ column: 'branch_id', table: 'branches' }],
    unique: [
      { columns: ['email'], noCase: ['email'] },
      // One active Branch CR for each branch.
      { columns: ['branch_id'], when: (r) => r.role === 'CAPTAIN' && r.active === 1 },
    ],
  },
  sports: {
    key: ID,
    columns: {
      id: text(), name: text(), description: text(''), template_key: text('custom'),
    },
    references: [],
    unique: [{ columns: ['name'], noCase: ['name'] }],
  },
  coach_sports: {
    key: ['user_id', 'sport_id'],
    columns: { user_id: text(), sport_id: text() },
    references: [
      { column: 'user_id', table: 'users', cascade: true },
      { column: 'sport_id', table: 'sports', cascade: true },
    ],
    unique: [],
  },
  categories: {
    key: ID,
    columns: {
      id: text(), sport_id: text(), name: text(), type: choice('INDIVIDUAL', 'TEAM'),
      min_size: int(), max_size: int(), deadline: text(''), format: choice('LEAGUE', 'KNOCKOUT'),
      pts_win: int(), pts_draw: int(), pts_loss: int(), engine: text('SCORE'), rules: text(''),
    },
    references: [{ column: 'sport_id', table: 'sports' }],
    unique: [{ columns: ['sport_id', 'name'], noCase: ['name'] }],
  },
  registrations: {
    key: ID,
    columns: {
      id: text(), category_id: text(), name: text(), contact_name: text(''),
      contact_phone: text(''), members: text(''),
      status: choice('PENDING', 'APPROVED', 'REJECTED'), created_at: int(),
      branch_id: textOrNull, year: int(0), team_label: text(''), logo_path: text(''),
    },
    references: [
      { column: 'category_id', table: 'categories' },
      { column: 'branch_id', table: 'branches' },
    ],
    unique: [{ columns: ['category_id', 'name'], noCase: ['name'] }],
  },
  matches: {
    key: ID,
    columns: {
      id: text(), category_id: text(), team_a_id: text(), team_b_id: text(), match_date: text(),
      match_time: text(''), venue: text(''), round: text(), status: MATCH_STATUS,
      score_a: intOrNull, score_b: intOrNull, score_note: text(''), is_final: int(0),
      assigned_to: textOrNull, updated_at: int(), updated_by: textOrNull, version: int(1),
      external_url: text(''), current_period: int(0), pen_a: intOrNull, pen_b: intOrNull,
    },
    references: [
      { column: 'category_id', table: 'categories' },
      { column: 'team_a_id', table: 'registrations' },
      { column: 'team_b_id', table: 'registrations' },
      { column: 'assigned_to', table: 'users' },
      { column: 'updated_by', table: 'users' },
    ],
    unique: [],
    check: (r) => r.team_a_id !== r.team_b_id,
  },
  match_periods: {
    key: ID,
    columns: {
      id: text(), match_id: text(), number: int(), side: text(''), score_a: int(0),
      score_b: int(0), wickets: int(0), balls: int(0), extras: int(0), tb_a: int(0),
      tb_b: int(0), pt_a: int(0), pt_b: int(0),
    },
    references: [{ column: 'match_id', table: 'matches', cascade: true }],
    unique: [{ columns: ['match_id', 'number'] }],
  },
  match_events: {
    key: ID,
    columns: {
      id: text(), match_id: text(), minute: int(0), side: text(), type: text(),
      player: text(''), created_by: textOrNull, created_at: int(),
    },
    references: [
      { column: 'match_id', table: 'matches', cascade: true },
      { column: 'created_by', table: 'users' },
    ],
    unique: [],
  },
  score_audit: {
    key: ID,
    columns: {
      id: text(), match_id: text(), changed_by: textOrNull, changed_at: int(), action: text(),
      old_score: text(''), new_score: text(''), reason: text(''),
    },
    references: [
      { column: 'match_id', table: 'matches', cascade: true },
      { column: 'changed_by', table: 'users' },
    ],
    unique: [],
  },
  event_rounds: {
    key: ID,
    columns: {
      id: text(), category_id: text(), stage: choice('HEAT', 'FINAL'), heat_number: int(0),
      event_date: text(), event_time: text(''), venue: text(''), status: MATCH_STATUS,
      is_final: int(0), assigned_to: textOrNull, updated_at: int(), updated_by: textOrNull,
      version: int(1),
    },
    references: [
      { column: 'category_id', table: 'categories' },
      { column: 'assigned_to', table: 'users' },
      { column: 'updated_by', table: 'users' },
    ],
    unique: [{ columns: ['category_id', 'stage', 'heat_number'] }],
  },
  event_entries: {
    key: ID,
    columns: {
      id: text(), round_id: text(), registration_id: text(), lane: int(0), time_ms: intOrNull,
      result_status: text(''), position: intOrNull, qualified: int(0), best_cm: intOrNull,
    },
    references: [
      { column: 'round_id', table: 'event_rounds', cascade: true },
      { column: 'registration_id', table: 'registrations' },
    ],
    unique: [{ columns: ['round_id', 'registration_id'] }],
  },
  event_attempts: {
    key: ID,
    columns: {
      id: text(), entry_id: text(), number: int(), distance_cm: intOrNull, foul: int(0),
    },
    references: [{ column: 'entry_id', table: 'event_entries', cascade: true }],
    unique: [{ columns: ['entry_id', 'number'] }],
  },
  event_audit: {
    key: ID,
    columns: {
      id: text(), round_id: text(), changed_by: textOrNull, changed_at: int(), action: text(),
      detail: text(''), reason: text(''),
    },
    references: [
      { column: 'round_id', table: 'event_rounds', cascade: true },
      { column: 'changed_by', table: 'users' },
    ],
    unique: [],
  },
  settings: {
    key: ['name'],
    columns: { name: text(), value: int() },
    references: [],
    unique: [],
  },
  admin_audit: {
    key: ID,
    columns: {
      id: text(), actor_id: textOrNull, actor_name: text(''), changed_at: int(), action: text(),
      detail: text(''),
    },
    references: [],
    unique: [],
  },
};

/**
 * Rows that only make sense together with another row. When a change to a match is not
 * accepted, the sets, goals and history written with it must not stay either.
 */
export const BELONGS_TO: Partial<Record<TableName, { table: TableName; column: string }>> = {
  match_periods: { table: 'matches', column: 'match_id' },
  match_events: { table: 'matches', column: 'match_id' },
  score_audit: { table: 'matches', column: 'match_id' },
  event_entries: { table: 'event_rounds', column: 'round_id' },
  event_audit: { table: 'event_rounds', column: 'round_id' },
  event_attempts: { table: 'event_entries', column: 'entry_id' },
};

/** The key of a row as text: the id, or the key columns joined with "|". */
export function keyOf(table: TableName, row: Row): string {
  return SCHEMA[table].key.map((column) => String(row[column])).join('|');
}

/** SQLite's NOCASE: only the letters A to Z are folded, as on Android. */
export function foldCase(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}
