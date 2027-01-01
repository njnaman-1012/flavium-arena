import { LocalDb } from '../src/data/localDb';
import type { Row, TableName } from '../src/data/schema';

/** A small festival with invented people, the same in every test. Ids are readable names. */
export function addFestival(db: LocalDb): void {
  const add = (table: TableName, rows: Row[]) => rows.forEach((row) => db.insert(table, row));
  db.transaction(() => {
    add('branches', [
      { id: 'it', name: 'Information Technology', code: 'IT' },
      { id: 'cs', name: 'Computer Science', code: 'CS' },
    ]);
    add('users', [
      { id: 'faculty', name: 'Faculty', email: 'faculty@flavium.test', role: 'FACULTY' },
      { id: 'core', name: 'Core', email: 'core@flavium.test', role: 'CORE' },
      { id: 'asoo', name: 'Asoo', email: 'asoo@flavium.test', role: 'ASOO_CORE' },
      { id: 'coach', name: 'Coach', email: 'coach@flavium.test', role: 'COACH' },
      { id: 'cr', name: 'CR of IT', email: 'cr@flavium.test', role: 'CAPTAIN', branch_id: 'it' },
    ]);
    add('sports', [
      { id: 'football', name: 'Football', template_key: 'football' },
      { id: 'badminton', name: 'Badminton', template_key: 'badminton' },
      { id: 'athletics', name: 'Athletics', template_key: 'athletics' },
    ]);
    add('coach_sports', [{ user_id: 'coach', sport_id: 'football' }]);
    const category = {
      min_size: 1, max_size: 1, format: 'LEAGUE', pts_win: 3, pts_draw: 1, pts_loss: 0,
    };
    add('categories', [
      { ...category, id: 'sevens', sport_id: 'football', name: "Men's 7-a-side", type: 'TEAM',
        min_size: 7, max_size: 10, rules: 'format=7-a-side' },
      { ...category, id: 'singles', sport_id: 'badminton', name: "Women's Singles",
        type: 'INDIVIDUAL', format: 'KNOCKOUT' },
      { ...category, id: 'mile', sport_id: 'athletics', name: 'Mile', type: 'INDIVIDUAL',
        engine: 'TIMED' },
    ]);
    const registration = { contact_phone: '9000000001', created_at: 1, status: 'APPROVED' };
    add('registrations', [
      { ...registration, id: 'team-it', category_id: 'sevens', name: 'IT Lions', branch_id: 'it',
        contact_name: 'Captain One', members: 'A\nB\nC\nD\nE\nF\nG', year: 2 },
      { ...registration, id: 'team-cs', category_id: 'sevens', name: 'CS Tigers', branch_id: 'cs',
        contact_name: 'Captain Two', members: 'H\nI\nJ\nK\nL\nM\nN', year: 3 },
      { ...registration, id: 'waiting', category_id: 'sevens', name: 'IT Waiting',
        branch_id: 'it', contact_name: 'Captain Three', status: 'PENDING' },
      { ...registration, id: 'player-it', category_id: 'singles', name: 'Player One',
        branch_id: 'it', contact_name: 'Parent One' },
      { ...registration, id: 'player-cs', category_id: 'singles', name: 'Player Two',
        branch_id: 'cs', contact_name: 'Parent Two' },
      { ...registration, id: 'runner', category_id: 'mile', name: 'Runner One', branch_id: 'it' },
    ]);
    const match = { match_date: '2027-01-15', updated_at: 1, updated_by: 'core' };
    add('matches', [
      { ...match, id: 'live', category_id: 'sevens', team_a_id: 'team-it', team_b_id: 'team-cs',
        round: 'League', status: 'LIVE', score_a: 1, score_b: 0, assigned_to: 'asoo' },
      { ...match, id: 'done', category_id: 'sevens', team_a_id: 'team-cs', team_b_id: 'team-it',
        round: 'League', status: 'COMPLETED', score_a: 2, score_b: 1, is_final: 1 },
      { ...match, id: 'next', category_id: 'singles', team_a_id: 'player-it',
        team_b_id: 'player-cs', round: 'Final', status: 'UPCOMING', match_date: 'TBD' },
    ]);
    add('match_periods', [
      { id: 'live-1', match_id: 'live', number: 1, score_a: 1 },
      { id: 'done-1', match_id: 'done', number: 1, score_a: 2, score_b: 1 },
    ]);
    add('match_events', [
      { id: 'goal-1', match_id: 'live', side: 'A', type: 'GOAL', player: 'A', minute: 4,
        created_by: 'asoo', created_at: 1 },
    ]);
    add('score_audit', [
      { id: 'audit-1', match_id: 'live', changed_by: 'asoo', changed_at: 1, action: 'SCORE',
        new_score: '1 - 0' },
    ]);
    add('event_rounds', [
      { id: 'race', category_id: 'mile', stage: 'FINAL', event_date: '2027-01-16',
        status: 'UPCOMING', updated_at: 1 },
    ]);
    add('event_entries', [{ id: 'race-1', round_id: 'race', registration_id: 'runner', lane: 1 }]);
    add('event_attempts', [{ id: 'try-1', entry_id: 'race-1', number: 1, distance_cm: 100 }]);
    add('settings', [
      { name: 'core_can_finalise', value: 1 }, { name: 'core_can_appoint_captains', value: 1 },
    ]);
    add('admin_audit', [
      { id: 'log-1', actor_id: 'faculty', actor_name: 'Faculty', changed_at: 1, action: 'SETTING' },
    ]);
  });
}

let counter = 0;
export const newId = (): string => `new-${++counter}`;

/** Saves a score the way the app does: the match, and a line in its history, together. */
export function score(db: LocalDb, by: string, match: string, a: number, b: number,
  more: Row = {}): string {
  const before = db.get('matches', match)!;
  const line = newId();
  db.transaction(() => {
    db.update('matches', match, {
      score_a: a, score_b: b, updated_by: by, updated_at: Date.now(),
      version: Number(before.version) + 1, ...more,
    });
    db.insert('score_audit', {
      id: line, match_id: match, changed_by: by, changed_at: Date.now(), action: 'SCORE',
      old_score: `${before.score_a} - ${before.score_b}`, new_score: `${a} - ${b}`,
    });
  });
  return line;
}

export const scoreOf = (db: LocalDb, match: string): string => {
  const row = db.get('matches', match)!;
  return `${row.score_a} - ${row.score_b}`;
};
