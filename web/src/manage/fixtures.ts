import type { LocalDb } from '../data/localDb';
import { isAsooCore, managesSport, Problem, require } from '../model/access';
import { festivalOf } from '../model/festival';
import type { Category } from '../model/types';
import { hasScore } from '../model/words';
import { problemWithLink } from '../scoring/liveLink';
import { actor, found, isDate, isTime, newId, type By } from './common';

// Fixtures, without their scores: MatchStore.saveFixture and deleteFixture.

/** The date of a fixture that is not decided yet. */
export const TBD = 'TBD';

export interface FixtureForm {
  a: string | null;
  b: string | null;
  date: string;
  time: string;
  venue: string;
  round: string;
  assignedTo: string | null;
  liveLink: string;
}

/** "version" is the one the form was opened with: a newer one is never overwritten. */
export function saveFixture(db: LocalDb, by: By,
  place: { category: string } | { id: string; version: number }, form: FixtureForm): string {
  const before = 'id' in place ? festivalOf(db).match(place.id) : undefined;
  const category = before?.category
    ?? festivalOf(db).category('category' in place ? place.category : '');
  const who = actor(db, by);
  require(managesSport(who, category?.sport.id ?? ''), who, 'create or edit fixtures');
  const game = found(category, 'The category of this fixture');
  if (!form.a || !form.b) {
    throw new Problem('Choose both sides of the fixture.');
  }
  if (form.a === form.b) {
    throw new Problem('A team cannot play against itself.');
  }
  checkSide(db, form.a, game);
  checkSide(db, form.b, game);
  const [date, time, round] = [form.date.trim(), form.time.trim(), form.round.trim()];
  if (date !== TBD && !isDate(date)) {
    throw new Problem('Choose the match date, or TBD if it is not decided yet.');
  }
  if (time && !isTime(time)) {
    throw new Problem('The match time must look like 16:30.');
  }
  if (!round) {
    throw new Problem('Round or stage is required.');
  }
  if (form.assignedTo && !isAsooCore(festivalOf(db).account(form.assignedTo) ?? null)) {
    throw new Problem('A match can only be assigned to an Asoo Core.');
  }
  const link = form.liveLink.trim();
  if (link && game.engine !== 'CRICKET') {
    throw new Problem('A live-score link can only be added to a cricket fixture.');
  }
  const wrong = problemWithLink(link);
  if (wrong) {
    throw new Problem(wrong);
  }
  const values = {
    team_a_id: form.a, team_b_id: form.b, match_date: date, match_time: time, venue: form.venue.trim(),
    external_url: link, round, assigned_to: form.assignedTo, updated_at: Date.now(), updated_by: by,
  };
  if (!('id' in place)) {
    const id = newId();
    db.insert('matches', { id, category_id: game.id, ...values, status: 'UPCOMING', version: 1 });
    return id;
  }
  const match = found(before, 'This match');
  if (hasScore(match) && (match.a.id !== form.a || match.b.id !== form.b)) {
    throw new Problem('This match already has a score, so its teams cannot be changed.');
  }
  if (match.version !== place.version) {
    throw new Problem('Someone else changed this match while you were editing it. Your changes were '
      + 'not saved. Open it again and retry.');
  }
  db.update('matches', place.id, { ...values, version: place.version + 1 });
  return place.id;
}

/** A side is an approved registration of the same category. */
function checkSide(db: LocalDb, id: string, category: Category): void {
  const side = festivalOf(db).registration(id);
  if (!side) {
    throw new Problem('One of the chosen sides no longer exists.');
  }
  if (side.category.id !== category.id) {
    throw new Problem(`${side.name} is not registered in this category.`);
  }
  if (!side.approved) {
    throw new Problem(`${side.name} is not approved yet.`);
  }
}

/** The score history of the match goes with it. */
export function deleteFixture(db: LocalDb, by: By, id: string): void {
  const match = festivalOf(db).match(id);
  const who = actor(db, by);
  require(managesSport(who, match?.category.sport.id ?? ''), who, 'delete fixtures');
  if (found(match, 'This match').isFinal) {
    throw new Problem('This result is official, so the fixture cannot be deleted. Reopen the result '
      + 'with a reason first.');
  }
  db.delete('matches', id);
}
