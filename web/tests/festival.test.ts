import 'fake-indexeddb/auto';
import { beforeAll, expect, test } from 'vitest';
import { LocalDb } from '../src/data/localDb';
import { festivalOf } from '../src/model/festival';
import { matchCard, registrationSummary } from '../src/ui/words';
import { addDemoFestival } from './demoFestival';

let db: LocalDb;
beforeAll(async () => {
  db = await LocalDb.open('festival-test');
  addDemoFestival(db);
});

test('names are ordered without looking at capital letters', () => {
  const festival = festivalOf(db);
  expect(festival.sports().map((sport) => sport.name)).toEqual(['Athletics', 'Badminton', 'Chess',
    'Cricket', 'Football', 'Lawn Tennis', 'Tug of War', 'Volleyball', 'zumba']);
  expect(festival.categoriesOf('football').map((category) => category.name))
    .toEqual(["Men's 7-a-side", "women's 5-a-side"]);
});

test('visitors see only approved entries, and never a phone number', () => {
  const registrations = festivalOf(db).registrations('foot');
  expect(registrations).toHaveLength(5);
  expect(registrations.some((r) => r.name === 'Waiting team')).toBe(false);
  expect(JSON.stringify(registrations)).not.toContain('9000000001');
  expect(registrations.map((r) => registrationSummary(r, r.category.isTeam, false)).join()).not.toContain('9000000001');
});

test('fixtures are ordered by date and time, and the ones without a date come last', () => {
  const dates = festivalOf(db).matches().map((m) => `${m.date} ${m.time}`);
  expect(dates).toEqual([...dates].sort());
  expect(dates.at(-1)).toBe('TBD ');
});

test('a fixture appears only together with its teams', () => {
  const now = () => festivalOf(db).matches().filter((m) => m.id === 'orphan').map((m) => matchCard(m).title);
  const match = {
    id: 'orphan', category_id: 'foot', team_a_id: 'foot-it', team_b_id: 'foot-late', match_date: 'TBD',
    round: 'League', status: 'UPCOMING', updated_at: 1, updated_by: 'core',
  };
  expect(() => db.insert('matches', match)).toThrow('refers to a row that is not here');
  expect(now()).toEqual([]);
  db.insert('registrations', { id: 'foot-late', category_id: 'foot', name: 'Late team', status: 'APPROVED', created_at: 1 });
  db.insert('matches', match);
  expect(now()).toEqual(['Information Technology — Year 3 vs Late team']);
});
