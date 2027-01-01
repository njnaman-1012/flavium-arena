import type { LocalDb } from '../data/localDb';
import { isFaculty, managesSport, Problem, require } from '../model/access';
import { festivalOf } from '../model/festival';
import { RuleSet } from '../model/rules';
import { engineFor, problemWithRules, templateOf, type Field, type Template } from '../model/templates';
import type { Category } from '../model/types';
import { actor, audit, found, isDate, newId, same, type By } from './common';

// Categories and their rules: CategoryStore.java and CategoryRules.java.

export interface CategoryForm {
  name: string;
  deadline: string;
  rules: RuleSet;
}

export function saveCategory(db: LocalDb, by: By, place: { sport: string } | { id: string },
  form: CategoryForm): string {
  const id = 'id' in place ? place.id : null;
  const stored = id === null ? undefined : festivalOf(db).category(id);
  const sportId = 'sport' in place ? place.sport : stored?.sport.id ?? '';
  const who = actor(db, by);
  require(managesSport(who, sportId), who, 'add or edit categories');
  if (id !== null) {
    found(stored, 'This category');
  }
  const sport = found(festivalOf(db).sport(sportId), 'The sport of this category');
  const [name, deadline] = [form.name.trim(), form.deadline.trim()];

  const template = templateOf(sport.templateKey);
  const rules = form.rules;
  const problem = problemWithRules(template, rules);
  if (problem) {
    throw new Problem(problem);
  }
  let engine = engineFor(template, rules);
  if (engine === 'SETS' && rules.int('sets_best_of', 1) % 2 === 0) {
    throw new Problem('"Best of" must be an odd number, so that a match always has a winner.');
  }
  const text = rules.toText();
  // Once matches have started the rules are locked. Faculty can still change them, and that is
  // written to the log.
  const started = id !== null && hasStarted(db, id);
  const unlocked = started && text !== db.get('categories', id)!.rules;
  if (unlocked && !isFaculty(who)) {
    throw new Problem('The rules of this category are locked because its matches have started. Only '
      + 'Faculty can change them now.');
  }
  // Results recorded in one way of scoring are not read in another, unless Faculty changes the
  // very answer that decides it.
  if (started && engineFor(template, stored!.rules) === engine) {
    engine = stored!.engine;
  }
  if (!name) {
    throw new Problem('Category name is required.');
  }
  const team = !rules.isIndividual();
  const min = team ? rules.int('team_min', 1) : 1;
  const max = team ? rules.int('team_max', min) : 1;
  if (min < 1 || max < min) {
    throw new Problem('Team size limits must be at least 1, and the maximum cannot be smaller than '
      + 'the minimum.');
  }
  if (deadline && !isDate(deadline)) {
    throw new Problem('The registration deadline must be a valid date.');
  }
  const points = {
    pts_win: rules.int('pts_win', 0), pts_draw: rules.int('pts_draw', 0), pts_loss: rules.int('pts_loss', 0),
  };
  if (Object.values(points).some((n) => n < 0)) {
    throw new Problem('Points cannot be negative.');
  }
  if (db.all('categories').some((c) => c.sport_id === sportId && c.id !== id && same(c.name, name))) {
    throw new Problem(`This sport already has a category named "${name}".`);
  }
  const values = {
    sport_id: sportId, name, type: team ? 'TEAM' : 'INDIVIDUAL', min_size: min, max_size: max, deadline,
    format: rules.isKnockout() ? 'KNOCKOUT' : 'LEAGUE', ...points, engine, rules: text,
  };
  const key = id ?? newId();
  db.transaction(() => {
    if (id === null) {
      db.insert('categories', { id: key, ...values });
    } else {
      db.update('categories', id, values);
    }
    if (unlocked) {
      audit(db, by, 'RULES_CHANGED', `Rules of "${name}" changed after its matches had started`);
    }
  });
  return key;
}

const hasStarted = (db: LocalDb, id: string): boolean =>
  db.all('matches').some((m) => m.category_id === id && (m.status !== 'UPCOMING' || m.score_a !== null))
  || db.all('event_rounds').some((r) => r.category_id === id && r.status !== 'UPCOMING');

export function deleteCategory(db: LocalDb, by: By, id: string): void {
  const who = actor(db, by);
  require(managesSport(who, festivalOf(db).category(id)?.sport.id ?? ''), who, 'delete categories');
  if ((['matches', 'event_rounds', 'registrations'] as const).some((table) =>
    db.all(table).some((r) => r.category_id === id))) {
    throw new Problem('This category still has registrations or fixtures. Delete those first.');
  }
  db.delete('categories', id);
}

/** The answers the form starts with for an existing category. */
export function rulesToEdit(category: Category): RuleSet {
  const template = templateOf(category.sport.templateKey);
  return category.rules.isEmpty() ? fromColumns(template, category)
    : template.defaults().with(category.rules.entries());
}

/** A category from before there were rules: they are worked out from what it has. */
function fromColumns(template: Template, c: Category): RuleSet {
  const rules = template.defaults();
  const field = (key: string) => template.fields.find((f) => f.key === key);
  const participation = field('participation');
  if (participation) {
    rules.put('participation', pick(participation, !c.isTeam, ['individual', 'singles'], 'Team'));
  }
  if (c.isTeam) {
    rules.put('team_min', String(c.minSize));
    rules.put('team_max', String(c.maxSize));
  }
  const format = field('format');
  if (format) {
    rules.put('format', pick(format, c.isKnockout, ['knockout'], 'League'));
  }
  rules.put('pts_win', String(c.ptsWin));
  rules.put('pts_draw', String(c.ptsDraw));
  rules.put('pts_loss', String(c.ptsLoss));
  return rules;
}

/** One of the wanted options, or else one that is not among them. */
function pick(field: Field, wanted: boolean, options: string[], otherwise: string): string {
  const all = field.options ?? [];
  const isOne = (option: string) => options.includes(option.toLowerCase());
  return (wanted ? all.find(isOne)
    : all.includes(otherwise) ? otherwise : all.find((option) => !isOne(option))) ?? field.default;
}
