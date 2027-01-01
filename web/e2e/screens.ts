/**
 * The visitor screens with the demo festival: the address in the web app, and what to tap in
 * the Android app, starting at the Home tab, to get to the same screen.
 */
export interface Screen {
  name: string;
  path: string;
  taps: string[];
  /** Taps in the web app after opening the address. */
  then?: string[];
}

const at = (name: string, path: string, ...taps: string[]): Screen => ({ name, path, taps });
const TEAMS = 'Teams and participants';
const FIXTURES = 'Fixtures and scores';
const TABLE = 'Points table and medals';
const KNOCKOUT = 'Knockout rounds and medals';
const PLACINGS = 'Placings and medals';

const foot = ['Discover', 'Football', "Men's 7-a-side"];
const cric = ['Discover', 'Cricket', "Men's T10"];
const badm = ['Discover', 'Badminton', "Men's Singles"];
const tennis = ['Discover', 'Lawn Tennis', 'Singles'];
const volley = ['Discover', 'Volleyball', 'Open'];
const chess = ['Discover', 'Chess', 'Rapid'];
const tug = ['Discover', 'Tug of War', 'Open'];
const run = ['Discover', 'Athletics', '100 m'];
const relay = ['Discover', 'Athletics', '4 x 100 m relay'];
const shot = ['Discover', 'Athletics', 'Shot put'];
const show = ['Discover', 'zumba', 'Show'];

const [IT, CE] = ['Information Technology — Year 3', 'Computer Engineering — Year 2'];
const [ME, EXTC] = ['Mechanical Engineering — Year 3', '2nd Year Electronics and Telecommunication'];

export const SCREENS: Screen[] = [
  at('home', '/'),
  { ...at('points-tables', '/', 'Points tables'), then: ['Points tables'] },
  at('discover', '/discover', 'Discover'),
  at('matches', '/matches', 'Matches'),
  at('results', '/matches/results', 'Matches', 'Results'),
  at('more', '/more', 'More'),
  at('medals', '/medals', 'More', 'Medal table'),
  at('branches', '/branches', 'More', 'Branches'),
  at('branch-it', '/branch/it', 'More', 'Branches', 'Information Technology'),
  at('branch-extc', '/branch/extc', 'More', 'Branches', '2nd Year Electronics and Telecommunication'),
  at('branch-civil', '/branch/civil', 'More', 'Branches', 'civil engineering'),
  at('sync', '/sync', 'More', 'Sync status'),
  at('reports', '/reports', 'More', 'Reports and downloads'),
  at('fixtures', '/fixtures', 'More', 'Search all fixtures'),
  at('about', '/about', 'More', 'About'),
  at('sport-football', '/sport/football', 'Discover', 'Football'),
  at('sport-athletics', '/sport/athletics', 'Discover', 'Athletics'),

  at('foot', '/category/foot', ...foot),
  at('foot-teams', '/category/foot/teams', ...foot, TEAMS),
  { ...at('foot-team', '/category/foot/teams', ...foot, TEAMS, IT), then: [IT] },
  at('foot-fixtures', '/category/foot/fixtures', ...foot, FIXTURES),
  at('foot-table', '/standings/foot', ...foot, TABLE),
  at('foot-live', '/match/f4', ...foot, FIXTURES, `${CE} vs ${EXTC}`),
  at('foot-shoot-out', '/match/f7', ...foot, FIXTURES, `${CE} vs ${ME}`),
  at('foot-tbd', '/match/f5', ...foot, FIXTURES, `${IT} vs ${EXTC}`),

  at('cricket', '/category/cric', ...cric),
  at('cricket-table', '/standings/cric', ...cric, TABLE),
  at('cricket-runs', '/match/c1', ...cric, FIXTURES, `${IT} vs ${CE}`),
  at('cricket-wickets', '/match/c2', ...cric, FIXTURES, `${ME} vs ${EXTC}`),
  at('cricket-chase', '/match/c3', ...cric, FIXTURES, `${IT} vs ${ME}`),
  at('cricket-super-over', '/match/c4', ...cric, FIXTURES, `${CE} vs ${EXTC}`),

  at('badminton', '/category/badm', ...badm),
  at('badminton-players', '/category/badm/teams', ...badm, TEAMS),
  { ...at('badminton-player', '/category/badm/teams', ...badm, TEAMS, 'chitra Example'),
    then: ['chitra Example'] },
  at('badminton-rounds', '/standings/badm', ...badm, KNOCKOUT),
  at('badminton-match', '/match/b1', ...badm, FIXTURES, 'Aarav Example (IT) vs Bela Example (CE)'),

  at('tennis', '/category/tennis', ...tennis),
  at('tennis-rounds', '/standings/tennis', ...tennis, KNOCKOUT),
  at('tennis-match', '/match/t1', ...tennis, FIXTURES, 'Aarav Example (IT) vs Bela Example (CE)'),

  at('volleyball', '/category/volley', ...volley),
  at('volleyball-table', '/standings/volley', ...volley, TABLE),
  at('volleyball-match', '/match/v2', ...volley, FIXTURES, `${ME} vs ${IT}`),

  at('chess', '/category/chess', ...chess),
  at('chess-table', '/standings/chess', ...chess, TABLE),
  at('chess-tie-break', '/match/h3', ...chess, FIXTURES, 'Aarav Example (IT) vs chitra Example (EXTC)'),
  at('chess-draw', '/match/h2', ...chess, FIXTURES, 'chitra Example (EXTC) vs Dev Example'),

  at('tug-of-war', '/category/tug', ...tug),
  at('tug-of-war-rounds', '/standings/tug', ...tug, KNOCKOUT),

  at('run', '/category/run', ...run),
  at('run-heats', '/category/run/rounds', ...run, 'Heats and final'),
  at('run-heat-1', '/round/run-h1', ...run, 'Heats and final', 'Heat 1'),
  at('run-heat-2', '/round/run-h2', ...run, 'Heats and final', 'Heat 2'),
  at('run-final', '/round/run-f', ...run, 'Heats and final', 'Final'),
  at('run-placings', '/standings/run', ...run, PLACINGS),
  at('relay-final', '/round/relay-f', ...relay, 'Final and results', 'Final'),
  at('relay-placings', '/standings/relay', ...relay, PLACINGS),
  at('shot-put', '/category/shot', ...shot),
  at('shot-put-final', '/round/shot-f', ...shot, 'Final and results', 'Final'),
  at('shot-put-placings', '/standings/shot', ...shot, PLACINGS),

  at('empty', '/category/plain', ...show),
  at('empty-teams', '/category/plain/teams', ...show, TEAMS),
  at('empty-fixtures', '/category/plain/fixtures', ...show, FIXTURES),
  at('empty-table', '/standings/plain', ...show, TABLE),
];

/** The lines of a screen. What has to differ (versions, times of day) is made the same. */
export function lines(text: string): string[] {
  return text.split(/[\n\t]/).map((line) => line.trim().replace(/\s+/g, ' ')
    .replace(/^Version .*/, 'Version')
    .replace(/^Good (morning|afternoon|evening)$/, 'Greeting')
    .replace(/^Last synced: .*/, 'Last synced')).filter(Boolean);
}
