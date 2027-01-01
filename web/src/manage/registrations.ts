import type { LocalDb } from '../data/localDb';
import type { Row } from '../data/schema';
import { isCr, managesSport, mayEdit, mayRegister, Problem, require } from '../model/access';
import { festivalOf } from '../model/festival';
import type { Branch, Category } from '../model/types';
import { sizeText, teamName, yearInName } from '../model/words';
import { actor, found, newId, same, today, type By } from './common';

// Teams and participants: RegistrationStore.java.

export interface RegistrationForm {
  branchId: string | null;
  /** 0 when it was not chosen: then the name of the branch decides. */
  year: number;
  name: string;
  teamLabel: string;
  contactName: string;
  contactPhone: string;
  members: string;
}

export function saveRegistration(db: LocalDb, by: By, place: { category: string } | { id: string },
  form: RegistrationForm): string {
  const id = 'id' in place ? place.id : null;
  const before = id === null ? undefined : found(festivalOf(db).registration(id), 'This registration');
  const category = before?.category
    ?? festivalOf(db).category('category' in place ? place.category : '');
  const sport = category?.sport.id ?? '';
  const who = actor(db, by);
  if (before) {
    require(mayEdit(who, before), who, 'edit this registration');
  }
  require(mayRegister(who, sport, form.branchId), who, 'register for this branch');
  const game = found(category, 'The category of this registration');
  const branch = festivalOf(db).branch(form.branchId ?? '');
  if (!branch) {
    throw new Problem('Choose the branch.');
  }
  const branchChanged = before?.branchId !== branch.id;
  if (branchChanged && !branch.active) {
    throw new Problem('This branch is deactivated. Choose an active branch.');
  }
  const year = checkYear(branch, form.year);
  const label = game.isTeam ? form.teamLabel.trim() : '';
  const name = game.isTeam ? teamName(branch.name, year, label) : form.name.trim();
  if (!name) {
    throw new Problem('Participant name is required.');
  }
  const members = tidyMembers(game, form.members);
  const others = db.where('registrations', (r) => r.category_id === game.id && r.id !== id);
  const here = others.filter((r) => r.branch_id === branch.id && r.year === year);
  if (others.some((r) => same(r.name, name))
      || (game.isTeam && here.some((r) => same(r.team_label, label)))) {
    throw new Problem(game.isTeam
      ? 'This branch already has a team for that year in this category. Give the second team a label '
        + 'such as "Team B".'
      : `"${name}" is already registered in this category.`);
  }
  if (!before && game.deadline && today() > game.deadline) {
    throw new Problem(`The registration deadline (${game.deadline}) has passed. Extend the deadline `
      + 'in the category settings first.');
  }
  // The limits hold for a new entry and for one that moves to another branch or year, so an
  // existing one can always be corrected.
  const counts = (r: Row) => r.status !== 'REJECTED';
  if (game.isTeam && (branchChanged || before?.year !== year)) {
    checkTeams(game, branch, year, label, here.filter(counts).length);
  }
  const most = Math.max(0, game.rules.int('max_entries', 0));
  if (!before && most > 0 && others.filter(counts).length >= most) {
    throw new Problem(`This category is full: it accepts ${most} entries.`);
  }
  const values = {
    name, branch_id: branch.id, year, team_label: label, contact_name: form.contactName.trim(),
    contact_phone: form.contactPhone.trim(), members,
  };
  if (id === null) {
    const key = newId();
    db.insert('registrations', {
      id: key, category_id: game.id, ...values, status: 'PENDING', created_at: Date.now(),
    });
    return key;
  }
  // A Branch CR who edits a rejected registration hands it in again.
  const again: Row = isCr(who) && before!.status === 'REJECTED' ? { status: 'PENDING' } : {};
  db.update('registrations', id, { ...values, ...again });
  return id;
}

/** A branch such as "Computer Science 2nd Year" decides the year by itself. */
function checkYear(branch: Branch, chosen: number): number {
  const says = yearInName(branch.name);
  const year = chosen || says;
  if (says !== 0 && year !== says) {
    throw new Problem(`${branch.name} is Year ${says}, so the academic year cannot be ${year}.`);
  }
  if (year < 1 || year > 4) {
    throw new Problem('Choose the academic year (1 to 4).');
  }
  return year;
}

function checkTeams(category: Category, branch: Branch, year: number, label: string,
  entered: number): void {
  const allowed = Math.max(1, category.rules.int('teams_per_branch', 1));
  const forYear = yearInName(branch.name) !== 0 ? '' : ` for Year ${year}`;
  if (entered >= allowed) {
    throw new Problem(allowed === 1
      ? `${branch.name} already has a team${forYear} in this category, and the category allows one `
        + 'team per branch and year.'
      : `${branch.name} already has ${entered} teams${forYear} in this category, which is the most `
        + 'the category allows.');
  }
  if (entered > 0 && !label) {
    throw new Problem(`This is an additional team of ${branch.name}. Give it a label such as "Team B".`);
  }
}

/** One name on each line, each once, as many as the category asks for. */
export function tidyMembers(category: Category, text: string): string {
  if (!category.isTeam) {
    return '';
  }
  const names: string[] = [];
  for (const member of text.split(/[\n,]/).map((part) => part.trim()).filter(Boolean)) {
    if (names.some((name) => name.toLowerCase() === member.toLowerCase())) {
      throw new Problem(`"${member}" is listed more than once in this team.`);
    }
    names.push(member);
  }
  if (names.length < category.minSize || names.length > category.maxSize) {
    throw new Problem(`This category needs ${sizeText(category)} per team. You listed ${names.length}.`);
  }
  return names.join('\n');
}

const isPlaying = (db: LocalDb, id: string): boolean =>
  db.all('matches').some((m) => m.team_a_id === id || m.team_b_id === id)
  || db.all('event_entries').some((e) => e.registration_id === id);

export function setStatus(db: LocalDb, by: By, id: string, status: 'APPROVED' | 'REJECTED'): void {
  const who = actor(db, by);
  const before = festivalOf(db).registration(id);
  require(managesSport(who, before?.category.sport.id ?? ''), who, 'approve or reject registrations');
  if (status !== 'APPROVED' && isPlaying(db, id)) {
    throw new Problem('This registration already has fixtures, so it must stay approved. Delete its '
      + 'fixtures first.');
  }
  found(db.update('registrations', id, { status }) || undefined, 'This registration');
}

export function deleteRegistration(db: LocalDb, by: By, id: string): void {
  const who = actor(db, by);
  const before = found(festivalOf(db).registration(id), 'This registration');
  require(mayEdit(who, before), who, 'delete this registration');
  if (isPlaying(db, id)) {
    throw new Problem('This registration has fixtures. Delete its fixtures first.');
  }
  db.delete('registrations', id);
}
