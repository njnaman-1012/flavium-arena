import catalogue from '../../app/src/main/assets/sport_templates.json' with { type: 'json' };
import type { LocalDb } from '../src/data/localDb';
import type { Row, TableName } from '../src/data/schema';

/**
 * A festival with invented people that uses every way of scoring, in every state. It is put
 * into the Android app and into the web app, and both must show the same (e2e/android.spec.ts).
 */
export function addDemoFestival(db: LocalDb): void {
  const add = (table: TableName, rows: Row[]) => rows.forEach((row) => db.insert(table, row));
  db.transaction(() => {
    add('branches', [
      { id: 'it', name: 'Information Technology', code: 'IT' },
      { id: 'ce', name: 'Computer Engineering', code: 'CE' },
      { id: 'me', name: 'Mechanical Engineering', code: 'ME' },
      { id: 'extc', name: '2nd Year Electronics and Telecommunication', code: 'EXTC' },
      { id: 'civil', name: 'civil engineering', code: '' },
      { id: 'old', name: 'Production Engineering', code: 'PE', active: 0 },
    ]);
    add('users', [{ id: 'core', name: 'Core', email: 'core@flavium.test', role: 'CORE' }]);
    const sports = ['football', 'cricket', 'badminton', 'lawn_tennis', 'volleyball', 'chess',
      'athletics', 'tug_of_war'];
    add('sports', sports.map((key) => ({
      id: key, name: catalogue.templates.find((t) => t.key === key)!.name, template_key: key,
    })));
    add('sports', [{ id: 'zumba', name: 'zumba', template_key: 'gone' }]);

    /** A category with the rules its sport starts with, and some of them changed. */
    const category = (id: string, sport: string, name: string, engine: string, changed: Row = {},
      more: Row = {}) => {
      const rules: Record<string, unknown> = {};
      for (const field of catalogue.templates.find((t) => t.key === sport)?.fields ?? []) {
        rules[field.key] = field.default;
      }
      Object.assign(rules, changed);
      const team = !['Singles', 'Individual'].includes(String(rules.participation));
      add('categories', [{
        id, sport_id: sport, name, engine, type: team ? 'TEAM' : 'INDIVIDUAL',
        min_size: team ? Number(rules.team_min ?? 1) : 1, max_size: team ? Number(rules.team_max ?? 1) : 1,
        format: String(rules.format ?? '').includes('Knockout') ? 'KNOCKOUT' : 'LEAGUE',
        pts_win: Number(rules.pts_win ?? 3), pts_draw: Number(rules.pts_draw ?? 1),
        pts_loss: Number(rules.pts_loss ?? 0),
        rules: Object.entries(rules).map(([key, value]) => `${key}=${value}`).join('\n'), ...more,
      }]);
    };
    category('foot', 'football', "Men's 7-a-side", 'SCORE', {}, { deadline: '2027-01-10' });
    category('footw', 'football', "women's 5-a-side", 'SCORE', { team_min: '5', team_max: '8' });
    category('cric', 'cricket', "Men's T10", 'CRICKET');
    category('badm', 'badminton', "Men's Singles", 'SETS');
    category('tennis', 'lawn_tennis', 'Singles', 'SETS');
    category('volley', 'volleyball', 'Open', 'SETS', { sets_best_of: '3', medals: 'Gold and Silver' });
    category('chess', 'chess', 'Rapid', 'RESULT', { format: 'League', medals: 'Gold only' });
    category('run', 'athletics', '100 m', 'TIMED', { qualify_per_heat: '1', fastest_losers: '1' });
    category('relay', 'athletics', '4 x 100 m relay', 'TIMED',
      { event_kind: 'Relay race', participation: 'Relay', heats: 'no' });
    category('shot', 'athletics', 'Shot put', 'MEASURED', { event_kind: 'Throw', heats: 'no' });
    category('tug', 'tug_of_war', 'Open', 'SETS', { medals: 'No medals' });
    category('plain', 'zumba', 'Show', 'SCORE', {}, { rules: '' });

    const entry = (id: string, category_id: string, name: string, branch_id: string | null, year = 0,
      members = '') => add('registrations', [{
      id, category_id, name, branch_id, year, members, status: 'APPROVED', created_at: 1,
      contact_name: members ? `Captain of ${name}` : 'A parent', contact_phone: '9000000001',
    }]);
    const players = (n: number) => Array.from({ length: n }, (_, i) => `Player ${i + 1}`).join('\n');
    const teams = (sport: string, size: number) => {
      entry(`${sport}-it`, sport, 'Information Technology — Year 3', 'it', 3, players(size));
      entry(`${sport}-ce`, sport, 'Computer Engineering — Year 2', 'ce', 2, players(size));
      entry(`${sport}-me`, sport, 'Mechanical Engineering — Year 3', 'me', 3, players(size));
      entry(`${sport}-extc`, sport, '2nd Year Electronics and Telecommunication', 'extc', 2, players(size));
    };
    teams('foot', 7);
    teams('cric', 11);
    teams('volley', 6);
    teams('relay', 4);
    teams('tug', 8);
    entry('foot-it-b', 'foot', 'Information Technology — Year 3 (B)', 'it', 3, players(7));
    add('registrations', [{ id: 'hidden', category_id: 'foot', name: 'Waiting team', branch_id: 'it',
      status: 'PENDING', created_at: 1, contact_phone: '9000000001' }]);
    for (const sport of ['badm', 'tennis', 'chess', 'run', 'shot']) {
      entry(`${sport}-1`, sport, 'Aarav Example', 'it', 3);
      entry(`${sport}-2`, sport, 'Bela Example', 'ce', 2);
      entry(`${sport}-3`, sport, 'chitra Example', 'extc', 2);
      entry(`${sport}-4`, sport, 'Dev Example', 'civil', 4);
    }
    entry('run-5', 'run', 'Esha Example', null);

    const match = (id: string, category_id: string, a: string, b: string, more: Row) =>
      add('matches', [{
        id, category_id, team_a_id: `${category_id}-${a}`, team_b_id: `${category_id}-${b}`,
        match_date: '2027-01-15', round: 'League', status: 'UPCOMING', updated_at: 1,
        updated_by: 'core', ...more,
      }]);
    const final = (score_a: number, score_b: number, more: Row = {}): Row =>
      ({ status: 'COMPLETED', is_final: 1, score_a, score_b, ...more });
    const periods = (of: string, list: Row[]) => add('match_periods', list.map((p, i) =>
      ({ id: `${of}-p${i + 1}`, match_id: of, number: i + 1, ...p })));

    match('f1', 'foot', 'it', 'ce', { ...final(3, 1), match_time: '09:30', venue: 'Main Ground' });
    match('f2', 'foot', 'me', 'extc', { ...final(2, 2), match_time: '11:00' });
    match('f3', 'foot', 'it', 'me', { ...final(0, 2), match_date: '2027-01-16' });
    match('f4', 'foot', 'ce', 'extc', { status: 'LIVE', score_a: 1, score_b: 1, current_period: 2,
      match_date: '2027-01-16', match_time: '16:00', venue: 'Main Ground' });
    match('f5', 'foot', 'it', 'extc', { match_date: 'TBD' });
    match('f6', 'foot', 'it', 'it-b', { ...final(4, 0), match_date: '2027-01-17' });
    match('f7', 'foot', 'ce', 'me', { status: 'COMPLETED', score_a: 1, score_b: 1, pen_a: 3, pen_b: 4,
      score_note: 'After extra time', match_date: '2027-01-18' });
    add('match_events', [
      { id: 'e1', match_id: 'f4', minute: 12, side: 'A', type: 'Goal', player: 'Player 4', created_at: 1 },
      { id: 'e2', match_id: 'f4', minute: 31, side: 'B', type: 'Goal', player: '', created_at: 2 },
      { id: 'e3', match_id: 'f4', minute: 0, side: 'B', type: 'Yellow card', player: 'Player 2', created_at: 3 },
    ]);

    const innings = (side: string, score_a: number, wickets: number, balls: number): Row =>
      ({ side, score_a, wickets, balls });
    match('c1', 'cric', 'it', 'ce', { ...final(98, 91), round: 'Group A',
      external_url: 'https://cricheroes.com/scorecard/1234567/example' });
    periods('c1', [innings('A', 98, 6, 60), innings('B', 91, 8, 60)]);
    match('c2', 'cric', 'me', 'extc', { ...final(75, 76), round: 'Group A', match_date: '2027-01-16' });
    periods('c2', [innings('A', 75, 10, 52), innings('B', 76, 4, 47)]);
    match('c3', 'cric', 'it', 'me', { status: 'PAUSED', score_a: 102, score_b: 40, round: 'Group A',
      match_date: '2027-01-17' });
    periods('c3', [innings('A', 102, 5, 60), innings('B', 40, 2, 27)]);
    match('c4', 'cric', 'ce', 'extc', { ...final(80, 80, { pen_a: 8, pen_b: 12 }), round: 'Group A',
      match_date: '2027-01-18' });
    periods('c4', [innings('A', 80, 5, 60), innings('B', 80, 6, 60)]);

    const sets = (...scores: [number, number, Row?][]) =>
      scores.map(([score_a, score_b, more]) => ({ score_a, score_b, ...more }));
    match('b1', 'badm', '1', '2', { ...final(2, 1), round: 'Semi-final', match_time: '10:00' });
    periods('b1', sets([21, 15], [18, 21], [30, 29]));
    match('b2', 'badm', '3', '4', { ...final(0, 2), round: 'Semi-final', match_time: '11:00' });
    periods('b2', sets([10, 21], [20, 22]));
    match('b3', 'badm', '2', '3', { ...final(2, 0), round: 'Third place', match_date: '2027-01-16',
      match_time: '10:00' });
    periods('b3', sets([21, 5], [21, 7]));
    match('b4', 'badm', '1', '4', { ...final(2, 0), round: 'Final', match_date: '2027-01-16',
      match_time: '12:00', venue: 'Indoor Hall' });
    periods('b4', sets([21, 19], [21, 11]));

    match('t1', 'tennis', '1', '2', { status: 'LIVE', score_a: 1, score_b: 0, round: 'Semi-final' });
    periods('t1', sets([7, 6, { tb_a: 7, tb_b: 4 }], [3, 2, { pt_a: 4, pt_b: 3 }]));
    match('t2', 'tennis', '3', '4', { status: 'POSTPONED', round: 'Semi-final', match_date: 'TBD' });

    match('v1', 'volley', 'it', 'ce', final(2, 0));
    periods('v1', sets([25, 20], [25, 23]));
    match('v2', 'volley', 'me', 'it', { ...final(2, 1), match_date: '2027-01-16' });
    periods('v2', sets([25, 27], [25, 18], [15, 12]));
    match('v3', 'volley', 'ce', 'me', { ...final(0, 2), match_date: '2027-01-17' });
    periods('v3', sets([11, 25], [24, 26]));

    match('h1', 'chess', '1', '2', final(1, 0));
    match('h2', 'chess', '3', '4', final(1, 1));
    match('h3', 'chess', '1', '3', { ...final(1, 1, { pen_a: 0, pen_b: 1 }), match_date: '2027-01-16' });
    match('h4', 'chess', '2', '4', { match_date: '2027-01-16', venue: 'Library' });

    match('g1', 'tug', 'it', 'ce', { ...final(2, 1), round: 'Final' });
    periods('g1', sets([1, 0], [0, 1], [1, 0]));

    const round = (id: string, category_id: string, more: Row) => add('event_rounds', [{
      id, category_id, stage: 'FINAL', event_date: '2027-01-16', status: 'UPCOMING', updated_at: 1,
      updated_by: 'core', ...more,
    }]);
    const entries = (round_id: string, list: Row[]) => add('event_entries', list.map((e, i) =>
      ({ id: `${round_id}-${i + 1}`, round_id, lane: i + 1, ...e })));
    round('run-h1', 'run', { stage: 'HEAT', heat_number: 1, event_time: '08:00', venue: 'Track',
      status: 'COMPLETED', is_final: 1 });
    entries('run-h1', [
      { registration_id: 'run-1', time_ms: 11230, position: 1, qualified: 1 },
      { registration_id: 'run-2', time_ms: 11890, position: 2, qualified: 1 },
      { registration_id: 'run-5', result_status: 'DNS' },
    ]);
    round('run-h2', 'run', { stage: 'HEAT', heat_number: 2, event_time: '08:10', venue: 'Track',
      status: 'COMPLETED' });
    entries('run-h2', [
      { registration_id: 'run-3', time_ms: 12050, result_status: 'DQ' },
      { registration_id: 'run-4', time_ms: 11500, position: 1, qualified: 1 },
    ]);
    round('run-f', 'run', { event_date: '2027-01-17', status: 'UPCOMING' });
    entries('run-f', [{ registration_id: 'run-1' }, { registration_id: 'run-4' }]);
    round('relay-f', 'relay', { event_time: '17:00', status: 'COMPLETED', is_final: 1 });
    entries('relay-f', [
      { registration_id: 'relay-it', time_ms: 62350, position: 2 },
      { registration_id: 'relay-ce', time_ms: 61000, position: 1 },
      { registration_id: 'relay-me', time_ms: 62350, position: 2 },
      { registration_id: 'relay-extc', time_ms: 69990, position: 4 },
    ]);
    round('shot-f', 'shot', { status: 'COMPLETED', is_final: 1 });
    entries('shot-f', [
      { registration_id: 'shot-1', best_cm: 1245, position: 1 },
      { registration_id: 'shot-2', best_cm: 1190, position: 2 },
      { registration_id: 'shot-3', best_cm: null },
    ]);
    add('event_attempts', [
      { id: 's1', entry_id: 'shot-f-1', number: 1, distance_cm: 1201 },
      { id: 's2', entry_id: 'shot-f-1', number: 2, foul: 1 },
      { id: 's3', entry_id: 'shot-f-1', number: 3, distance_cm: 1245 },
      { id: 's4', entry_id: 'shot-f-2', number: 1, distance_cm: 1190 },
      { id: 's5', entry_id: 'shot-f-3', number: 1, foul: 1 },
    ]);
  });
}
