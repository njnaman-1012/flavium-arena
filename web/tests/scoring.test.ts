import { expect, test } from 'vitest';
import { RuleSet } from '../src/model/rules';
import type { Category, Entry, Match, Period, Registration, Round } from '../src/model/types';
import { branchLine, yearInName } from '../src/model/words';
import { problemWithLink } from '../src/scoring/liveLink';
import { isFinalRound, isThirdPlaceRound, medalAt, medalsFor, medalTable, type Medal } from '../src/scoring/medals';
import { SetRules, tennisLabel } from '../src/scoring/sets';
import { standings } from '../src/scoring/standings';
import { attemptList, attemptText, cricketInWords, entryBadge, periodName, resultInWords, roundRules } from '../src/scoring/summary';

// The tests of the Android app (app/src/test) with the same numbers and the same answers.

const rules = (values: Record<string, unknown> = {}) =>
  new RuleSet(Object.entries(values).map(([name, value]) => `${name}=${value}`).join('\n'));
const category = (more: Partial<Category> = {}) => ({
  isTeam: true, ptsWin: 3, ptsDraw: 1, ptsLoss: 0, engine: 'SCORE', rules: rules(), ...more,
}) as Category;
const team = (id: string, more: Partial<Registration> = {}) => ({
  id, name: id, category: category(), branchId: null, branchName: '', branchCode: '', year: 0,
  members: '', approved: true, ...more,
}) as Registration;
const match = (a: Registration, b: Registration, scoreA: number | null, scoreB: number | null,
  more: Partial<Match> = {}) => ({
  category: category(), a, b, scoreA, scoreB, penA: null, penB: null, isFinal: true, status: 'LIVE', ...more,
}) as Match;

// ----- Medals -----

test('the category rule decides how many medals there are', () => {
  expect(['Gold, Silver and Bronze', 'Gold and Silver', 'Gold only', 'No medals', ''].map(medalsFor))
    .toEqual([3, 2, 1, 0, 3]);
});

test('positions become medals only as far as the rule allows', () => {
  expect([1, 2, 3, 4, 0].map((position) => medalAt(position, 3)))
    .toEqual(['Gold', 'Silver', 'Bronze', undefined, undefined]);
  expect([medalAt(3, 2), medalAt(2, 1), medalAt(1, 0)]).toEqual([undefined, undefined, undefined]);
});

test('only the final and the third place match decide knockout medals', () => {
  expect(['Final', '  final ', 'Semi-final', 'Quarter final', 'League Round 1', ''].map(isFinalRound))
    .toEqual([true, true, false, false, false, false]);
  expect(['Third place', '3rd place play-off', 'Bronze medal match', 'Final', 'Semi-final']
    .map(isThirdPlaceRound)).toEqual([true, true, true, false, false]);
});

const branches = (...names: string[]) =>
  names.map((name) => ({ id: name[0]!.toLowerCase(), name, active: name !== 'Xunassigned' }));
const wins = (list: [string | null, Medal][]) =>
  list.map(([branchId, medal]) => ({ medal, who: { branchId } }));

test('the table is ordered by gold, then silver, then bronze', () => {
  const table = medalTable(wins([['a', 'Gold'], ['b', 'Silver'], ['b', 'Silver'], ['b', 'Silver'],
    ['b', 'Bronze'], ['b', 'Bronze'], ['c', 'Gold'], ['c', 'Bronze']]),
  branches('Alpha', 'Beta', 'Civil', 'Delta'));
  expect(table.map((row) => [row.branch.name, row.rank, row.total]))
    .toEqual([['Civil', 1, 2], ['Alpha', 2, 1], ['Beta', 3, 5], ['Delta', 4, 0]]);
});

test('branches with the same medals share a rank', () => {
  const table = medalTable(wins([['b', 'Gold'], ['a', 'Gold'], ['c', 'Silver']]),
    branches('Alpha', 'Beta', 'Civil'));
  expect(table.map((row) => [row.branch.name, row.rank])).toEqual([['Alpha', 1], ['Beta', 1], ['Civil', 3]]);
});

test('medals without an active branch are not counted', () => {
  const table = medalTable(wins([['x', 'Gold'], [null, 'Gold'], ['gone', 'Silver'], ['a', 'Bronze']]),
    branches('Alpha', 'Xunassigned'));
  expect(table.map((row) => [row.branch.name, row.gold, row.bronze])).toEqual([['Alpha', 0, 1]]);
});

// ----- Points table -----

const [alpha, bravo, charlie] = [team('Alpha'), team('Bravo'), team('Charlie')];
const teams = [alpha, bravo, charlie, team('Delta', { approved: false })];

test('a win, a draw and a loss give the points of the category', () => {
  const table = standings(category(), teams, [match(alpha, bravo, 2, 0), match(bravo, charlie, 1, 1)]);
  expect(table.map((row) => [row.who.name, row.points, row.played, row.drawn, row.lost]))
    .toEqual([['Alpha', 3, 1, 0, 0], ['Charlie', 1, 1, 1, 0], ['Bravo', 1, 2, 1, 1]]);
});

test('a level match decided by a shoot-out is a win and a loss', () => {
  const table = standings(category(), teams, [match(alpha, bravo, 1, 1, { penA: 3, penB: 4 })]);
  expect(table[0]).toMatchObject({ who: bravo, won: 1, points: 3, scored: 1, drawn: 0 });
  expect(table.find((row) => row.who === alpha)).toMatchObject({ lost: 1, points: 0, drawn: 0 });
});

test('results that are not final do not count', () => {
  const table = standings(category(), teams, [match(alpha, bravo, 5, 0, { isFinal: false })]);
  expect(table.every((row) => row.played === 0 && row.points === 0)).toBe(true);
});

test('equal points are separated by the difference', () => {
  const table = standings(category(), teams, [match(alpha, charlie, 1, 0), match(bravo, charlie, 4, 0)]);
  expect(table.map((row) => row.who.name)).toEqual(['Bravo', 'Alpha', 'Charlie']);
});

// ----- Races and throws -----

const entry = (more: Partial<Entry> = {}) =>
  ({ timeMs: null, bestCm: null, resultStatus: '', attempts: [], ...more }) as unknown as Entry;

test('the result of a race is its time', () => {
  expect(entryBadge(false, entry())).toBe('');
  expect(entryBadge(false, entry({ timeMs: 62350 }))).toBe('1:02.35');
  expect(entryBadge(false, entry({ timeMs: 62350, resultStatus: 'DQ' }))).toBe('DQ');
});

test('the result of a throw is the best distance in metres', () => {
  const attempts = [1245, null, 1190].map((distanceCm, i) =>
    ({ number: i + 1, distanceCm, foul: distanceCm === null }));
  expect(entryBadge(true, entry())).toBe('');
  expect(entryBadge(true, entry({ bestCm: 1245, attempts }))).toBe('12.45 m');
  expect(attemptList(attempts)).toBe('1: 12.45   2: foul   3: 11.90');
  expect(attemptText(attempts[1]!)).toBe('foul');
  expect(entryBadge(true, entry({ bestCm: 1245, resultStatus: 'DNS' }))).toBe('DNS');
});

test('the line with the rules suits the kind of event', () => {
  const say = (engine: string, isHeat: boolean, values: Record<string, number>) =>
    roundRules({ category: category({ engine, rules: rules(values) } as Partial<Category>), isHeat } as Round);
  const race = { lanes: 6, qualify_per_heat: 2, fastest_losers: 2 };
  expect(say('TIMED', true, race))
    .toBe('Lanes: 6\nQualifying: first 2 of each heat, plus the 2 fastest of the rest');
  expect(say('TIMED', false, race)).toBe('Lanes: 6');
  expect(say('TIMED', true, { qualify_per_heat: 3, fastest_losers: 0 }))
    .toBe('Lanes: 8\nQualifying: first 3 of each heat');
  expect(say('MEASURED', false, { attempts: 3, finalists: 8, extra_attempts: 3 }))
    .toBe('Attempts: 3, then 3 more for the best 8');
  expect(say('MEASURED', false, { attempts: 4 })).toBe('Attempts: 4');
  expect(say('MEASURED', false, { attempts: 4, finalists: 0, extra_attempts: 3 })).toBe('Attempts: 4');
  expect(say('MEASURED', false, {})).toBe('Attempts: 3');
});

// ----- The words under a score -----

const ce = team('Computer Engineering — Year 3', { branchCode: 'CE', year: 3 });
const me = team('Mechanical Engineering — Year 3', { branchCode: 'ME', year: 3 });

test('periods are named and followed by extra time and the shoot-out', () => {
  const football = rules({ periods: 2, period_name: 'Half' });
  expect([1, 2, 3, 4].map((n) => periodName(football, n)))
    .toEqual(['Half 1 of 2', 'Half 2 of 2', 'Extra time', 'Shoot-out']);
  expect(periodName(rules(), 1)).toBe('Period 1');
});

test('a win, a draw and a tie-break are said in words', () => {
  const say = (a: number | null, b: number | null, more = {}) => resultInWords(match(ce, me, a, b, more));
  expect([say(null, null), say(1, 0), say(0, 1), say(0, 0)])
    .toEqual(['No result yet', 'CE Y3 won', 'ME Y3 won', 'Draw']);
  expect(say(1, 1, { penA: 1, penB: 0 })).toBe('Draw. CE Y3 won the tie-break');
});

const innings = (side: string, scoreA: number, wickets: number) => ({ side, scoreA, wickets }) as Period;
const cricket = (list: Period[], players = 11, more: Partial<Match> = {}) => cricketInWords(
  match(ce, me, null, null, { category: category({ rules: rules({ team_min: players }) }), ...more }), list);

test('cricket shows the target while the chase is on', () => {
  const first = innings('A', 120, 6);
  expect(cricket([])).toBe('Runs. No innings entered yet');
  expect(cricket([first])).toBe('Runs. Target for the side batting second: 121');
  expect(cricket([first, innings('B', 40, 1)])).toBe('Runs. Chasing 121');
});

test('a cricket result is by runs or by wickets', () => {
  const done = { status: 'COMPLETED' };
  const say = (one: Period, two: Period, players = 11) => cricket([one, two], players, done);
  expect(say(innings('A', 120, 6), innings('B', 108, 10))).toBe('CE Y3 won by 12 runs');
  expect(say(innings('A', 120, 6), innings('B', 121, 4))).toBe('ME Y3 won by 6 wickets');
  expect(say(innings('B', 90, 10), innings('A', 85, 10))).toBe('ME Y3 won by 5 runs');
  expect(say(innings('A', 100, 5), innings('B', 100, 9))).toBe('Scores level');
  expect(say(innings('A', 50, 6), innings('B', 51, 2), 7)).toBe('ME Y3 won by 4 wickets');
  expect(cricket([innings('A', 80, 5), innings('B', 80, 6)], 11,
    { ...done, scoreA: 80, scoreB: 80, penA: 8, penB: 12 }))
    .toBe('Scores level. ME Y3 won the super over (8 - 12)');
});

// ----- Sets -----

const sets = (bestOf: number, target: number, winBy: number, cap: number, deciding: number, more = {}) =>
  new SetRules(rules({ sets_best_of: bestOf, set_target: target, set_win_by: winBy, set_cap: cap,
    deciding_target: deciding, ...more }));
const tennis = { tiebreak: 'yes', tiebreak_at: 6, tiebreak_points: 7 };

test.each<[string, SetRules, [number, number, number, 'a' | 'b' | null][]]>([
  ['to 15, two clear', sets(3, 15, 2, 0, 0),
    [[1, 15, 14, null], [1, 16, 14, 'a'], [1, 15, 13, 'a'], [1, 20, 22, 'b'], [1, 21, 20, null], [1, 14, 3, null]]],
  ['volleyball with a short fifth set', sets(5, 25, 2, 0, 15),
    [[1, 15, 3, null], [1, 25, 23, 'a'], [5, 15, 13, 'a'], [4, 15, 13, null]]],
  ['badminton with a cap', sets(3, 21, 2, 30, 0), [[1, 29, 28, null], [1, 30, 29, 'a']]],
  ['a frame of pool', sets(5, 1, 1, 0, 0), [[1, 0, 1, 'b']]],
  ['table tennis', sets(5, 11, 2, 0, 0), [[1, 11, 10, null], [1, 12, 10, 'a']]],
  ['tennis', sets(3, 6, 2, 0, 0, tennis),
    [[1, 6, 4, 'a'], [1, 6, 5, null], [1, 7, 5, 'a'], [1, 6, 6, null], [1, 6, 7, 'b']]],
  ['tennis without a tie-break', sets(3, 6, 2, 0, 0), [[1, 7, 6, null], [1, 8, 6, 'a']]],
  ['tennis with a match tie-break to ten',
    sets(3, 6, 2, 0, 0, { ...tennis, deciding_set: 'Match tie-break to 10' }),
    [[3, 10, 9, null], [3, 11, 9, 'a'], [3, 4, 10, 'b']]],
])('who won a set: %s', (_, how, scores) => {
  for (const [set, a, b, won] of scores) {
    expect(how.winnerOf(set, a, b), `set ${set}: ${a} - ${b}`).toBe(won);
  }
});

test('points inside a game of tennis use deuce and advantage', () => {
  expect([[0, 0], [3, 2], [3, 3], [4, 3], [4, 4], [5, 6]].map(([a, b]) => tennisLabel(a!, b!)))
    .toEqual(['0 - 0', '40 - 30', 'Deuce', 'Advantage A', 'Deuce', 'Advantage B']);
});

// ----- Links, rules and years -----

test('only secure links of CricHeroes matches are opened', () => {
  for (const good of ['', '   ', 'https://cricheroes.com/scorecard/1234567/some-match',
    'https://www.cricheroes.com/scorecard/1234567/x', 'https://cricheroes.in/scorecard/1234567/x',
    '  https://cricheroes.com/scorecard/1/x  ']) {
    expect(problemWithLink(good), good).toBeNull();
  }
  for (const bad of ['http://cricheroes.com/scorecard/1/x', 'https://example.com/scorecard/1/x',
    'https://cricheroes.com.evil.example/a', 'https://notcricheroes.com/scorecard/1',
    'https://cricheroes.com', 'https://cricheroes.com/', 'cricheroes.com/scorecard/1/x',
    'javascript:alert(1)', 'https://cricheroes.com/score card']) {
    expect(problemWithLink(bad), bad).not.toBeNull();
  }
});

test('rules are read from their text', () => {
  const read = new RuleSet('sets_best_of=3\nnote=first line second line\nlabel=a=b');
  expect([read.int('sets_best_of', 0), read.get('note'), read.get('label'), read.int('missing', 7)])
    .toEqual([3, 'first line second line', 'a=b', 7]);
  expect(new RuleSet('').isEmpty()).toBe(true);
});

test('the year is read from the name of a branch and not repeated', () => {
  const years: Record<string, number> = {
    'Computer Science 1st Year': 1, 'Computer Science 2nd Year': 2,
    'MBA Tech. Computer Engineering 3RD YEAR': 3, 'Civil (4th-Year)': 4, 'IT Second Year': 2,
    'IT Year 3': 3, 'IT 2 nd  year': 2, 'Information Technology': 0, 'IT 5th Year': 0,
    'IT 12nd Year': 0, 'IT Year 2027': 0, 'IT 1st Year and 2nd Year': 0, '3 Yearlings': 0,
  };
  for (const [name, year] of Object.entries(years)) {
    expect(yearInName(name), name).toBe(year);
  }
  const line = (branchName: string, year: number) => branchLine({ branchName, year });
  expect([line('Computer Science 2nd Year', 2), line('Computer Science 2nd Year', 3),
    line('Civil Engineering', 4), line('Civil Engineering', 0)])
    .toEqual(['Computer Science 2nd Year', 'Computer Science 2nd Year — Year 3',
      'Civil Engineering — Year 4', 'Civil Engineering']);
});
