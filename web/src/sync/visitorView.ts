import type { Row, TableName } from '../data/schema';
import type { Change } from './change';

/**
 * What the phone of a visitor keeps. The public part of the server also says who scores a
 * fixture and who changed it last, which a visitor does not need. So for people who are not
 * logged in these columns are emptied before a row is stored, and accounts and settings are
 * not stored at all.
 *
 * The same list decides what goes into the public file (docs/WEB_APP_PLAN.md, section 7). It
 * names what may stay: a new column is left out until somebody adds it here.
 */
export const VISITOR_COLUMNS: Partial<Record<TableName, readonly string[]>> = {
  branches: ['id', 'name', 'code', 'active'],
  sports: ['id', 'name', 'description', 'template_key'],
  categories: ['id', 'sport_id', 'name', 'type', 'min_size', 'max_size', 'deadline', 'format',
    'pts_win', 'pts_draw', 'pts_loss', 'engine', 'rules'],
  registrations: ['id', 'category_id', 'name', 'contact_name', 'members', 'status', 'branch_id',
    'year', 'team_label'],
  matches: ['id', 'category_id', 'team_a_id', 'team_b_id', 'match_date', 'match_time', 'venue',
    'round', 'status', 'score_a', 'score_b', 'score_note', 'is_final', 'external_url',
    'current_period', 'pen_a', 'pen_b'],
  match_periods: ['id', 'match_id', 'number', 'side', 'score_a', 'score_b', 'wickets', 'balls',
    'extras', 'tb_a', 'tb_b', 'pt_a', 'pt_b'],
  match_events: ['id', 'match_id', 'minute', 'side', 'type', 'player', 'created_at'],
  event_rounds: ['id', 'category_id', 'stage', 'heat_number', 'event_date', 'event_time', 'venue',
    'status', 'is_final'],
  event_entries: ['id', 'round_id', 'registration_id', 'lane', 'time_ms', 'result_status',
    'position', 'qualified', 'best_cm'],
  event_attempts: ['id', 'entry_id', 'number', 'distance_cm', 'foul'],
};

/** Columns that must have a value although it says nothing. */
const FILLER: Partial<Record<TableName, Row>> = {
  registrations: { created_at: 0 },
  matches: { updated_at: 0 },
  event_rounds: { updated_at: 0 },
};

/** The row as a visitor's phone keeps it, or null when it keeps nothing of it. */
export function visitorView(row: Change): Change | null {
  const allowed = VISITOR_COLUMNS[row.table];
  if (!allowed) {
    return null;
  }
  if (row.deleted) {
    return { ...row, level: 0 };
  }
  const values: Record<string, Row[string]> = { ...FILLER[row.table] };
  for (const name of allowed) {
    const value = row.values[name];
    if (value !== undefined) {
      values[name] = value;
    }
  }
  // The contact of a team is shown as its captain. For a single participant it is not shown
  // anywhere, so it is not kept.
  if (row.table === 'registrations' && row.values.members === '') {
    values.contact_name = '';
  }
  return { ...row, values, level: 0 };
}
