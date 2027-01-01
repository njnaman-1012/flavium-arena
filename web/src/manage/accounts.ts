import type { LocalDb } from '../data/localDb';
import {
  isAdmin, isRole, managesAccounts, Problem, require, roleLabel, SETTINGS, type Account,
} from '../model/access';
import { festivalOf } from '../model/festival';
import { actor, audit, found, newId, same, type By } from './common';

// Accounts of organisers: AccountStore.java. The password belongs to Firebase (cloud/identity.ts)
// and never comes here.

export interface AccountForm {
  name: string;
  email: string;
  role: string;
  branchId: string | null;
}

const CR_EXISTS = 'This branch already has an active Branch CR. Deactivate or reassign that Branch '
  + 'CR first.';

/** Faculty see every account; a Core those a Core may manage, and their own. */
export function visibleAccounts(db: LocalDb, by: By): Account[] {
  const who = actor(db, by);
  require(isAdmin(who), who, 'view accounts');
  const crs = festivalOf(db).setting(SETTINGS.coresAppointCrs);
  return festivalOf(db).accounts().filter((a) => a.id === by || managesAccounts(who, a.role, crs));
}

function authority(db: LocalDb, by: By, role: string, action: string): void {
  if (!isRole(role)) {
    throw new Problem('Choose a valid role.');
  }
  const who = actor(db, by);
  require(managesAccounts(who, role, festivalOf(db).setting(SETTINGS.coresAppointCrs)), who, action);
}

const target = (db: LocalDb, id: string): Account =>
  found(festivalOf(db).account(id), 'This account');

/** Same rules as on Android, so that an account made here works there. */
export function problemWithPassword(password: string): string | null {
  if (password.length < 8) {
    return 'Password must have at least 8 characters.';
  }
  return /\p{L}/u.test(password) && /\p{Nd}/u.test(password) ? null
    : 'Password must contain at least one letter and one number.';
}

function checkDetails(form: AccountForm): { name: string; email: string } {
  const [name, email] = [form.name.trim(), form.email.trim()];
  if (!name) {
    throw new Problem('Name is required.');
  }
  if (!email.includes('@') || email.includes(' ')) {
    throw new Problem('Enter a valid email address.');
  }
  return { name, email };
}

const isTaken = (db: LocalDb, email: string, id: string | null): boolean =>
  db.all('users').some((u) => u.id !== id && same(u.email, email));

/** A Branch CR has one active branch, and a branch one active CR. Other roles have none. */
function checkBranch(db: LocalDb, role: string, branch: string | null, id: string | null):
string | null {
  if (role !== 'CAPTAIN') {
    return null;
  }
  if (branch === null) {
    throw new Problem('Choose the branch this Branch CR manages.');
  }
  if (!festivalOf(db).branch(branch)?.active) {
    throw new Problem('Choose an active branch.');
  }
  if (festivalOf(db).accounts().some((a) => a.id !== id && a.role === 'CAPTAIN' && a.active
      && a.branchId === branch)) {
    throw new Problem(CR_EXISTS);
  }
  return branch;
}

function checkNotLastFaculty(db: LocalDb, who: Account): void {
  const faculty = festivalOf(db).accounts().filter((a) => a.role === 'FACULTY' && a.active);
  if (who.role === 'FACULTY' && who.active && faculty.length <= 1) {
    throw new Problem('This is the only active Faculty account. Add another Faculty account first.');
  }
}

function checkNoOpenMatches(db: LocalDb, who: Account): void {
  if ((['matches', 'event_rounds'] as const).some((table) =>
    db.all(table).some((r) => r.assigned_to === who.id && r.is_final === 0))) {
    throw new Problem(`${who.name} is still assigned to matches that are not final. Reassign those `
      + 'matches first.');
  }
}

export function createAccount(db: LocalDb, by: By, form: AccountForm, password: string): string {
  authority(db, by, form.role, `create ${roleLabel(form.role)} accounts`);
  const branch = checkBranch(db, form.role, form.branchId, null);
  const { name, email } = checkDetails(form);
  const weak = problemWithPassword(password);
  if (weak) {
    throw new Problem(weak);
  }
  if (isTaken(db, email, null)) {
    throw new Problem('An account with this email already exists.');
  }
  const id = newId();
  db.transaction(() => {
    db.insert('users', { id, name, email, role: form.role, active: 1, branch_id: branch });
    audit(db, by, 'ACCOUNT_CREATED', `${roleLabel(form.role)} account created: ${name}`);
  });
  return id;
}

export function updateAccount(db: LocalDb, by: By, id: string, form: AccountForm): void {
  const before = target(db, id);
  // Authority over the role the account has AND over the new one.
  authority(db, by, before.role, `edit ${roleLabel(before.role)} accounts`);
  authority(db, by, form.role, `give someone the ${roleLabel(form.role)} role`);
  const changes = before.role !== form.role;
  if (changes && by === id) {
    throw new Problem('You cannot change your own role.');
  }
  const details = checkDetails(form);
  if (isTaken(db, details.email, id)) {
    throw new Problem('Another account already uses this email.');
  }
  if (changes) {
    checkNotLastFaculty(db, before);
    checkNoOpenMatches(db, before);
  }
  const branch = checkBranch(db, form.role, form.branchId, id);
  db.transaction(() => {
    db.update('users', id, { ...details, role: form.role, branch_id: branch });
    if (form.role !== 'COACH') {
      before.sportIds.forEach((sport) => db.delete('coach_sports', `${id}|${sport}`));
    }
    audit(db, by, 'ACCOUNT_UPDATED', `${details.name}: ${roleLabel(before.role)}`
      + (changes ? ` changed to ${roleLabel(form.role)}` : ' details edited'));
  });
}

export function setAccountActive(db: LocalDb, by: By, id: string, active: boolean): void {
  const who = target(db, id);
  authority(db, by, who.role, `${active ? 'reactivate' : 'deactivate'} a ${roleLabel(who.role)}`);
  if (by === id) {
    throw new Problem('You cannot deactivate your own account.');
  }
  if (active) {
    checkBranch(db, who.role, who.branchId, id);
  } else {
    checkNotLastFaculty(db, who);
    checkNoOpenMatches(db, who);
  }
  db.transaction(() => {
    db.update('users', id, { active: active ? 1 : 0 });
    audit(db, by, active ? 'ACCOUNT_REACTIVATED' : 'ACCOUNT_DEACTIVATED',
      `${roleLabel(who.role)} ${who.name}`);
  });
}

/** Where an account leaves its name: such an account stays, deactivated. */
const TRACES = [['matches', 'assigned_to'], ['matches', 'updated_by'], ['score_audit', 'changed_by'],
  ['event_rounds', 'assigned_to'], ['event_rounds', 'updated_by'], ['event_audit', 'changed_by'],
  ['match_events', 'created_by']] as const;

export function removeAccount(db: LocalDb, by: By, id: string): void {
  const who = target(db, id);
  authority(db, by, who.role, `remove a ${roleLabel(who.role)}`);
  if (by === id) {
    throw new Problem('You cannot remove your own account.');
  }
  checkNotLastFaculty(db, who);
  if (TRACES.some(([table, column]) => db.all(table).some((r) => r[column] === id))) {
    throw new Problem(`${who.name} appears in match records, so the account cannot be removed. `
      + 'Deactivate it instead.');
  }
  db.transaction(() => {
    db.delete('users', id);
    audit(db, by, 'ACCOUNT_REMOVED', `${roleLabel(who.role)} ${who.name}`);
  });
}

export function setCoachSports(db: LocalDb, by: By, id: string, sports: readonly string[]): void {
  const who = target(db, id);
  authority(db, by, 'COACH', 'assign sports to a Coach');
  if (who.role !== 'COACH') {
    throw new Problem(`${who.name} is not a Coach.`);
  }
  const names = sports.map((sport) => {
    const known = festivalOf(db).sport(sport);
    if (!known) {
      throw new Problem('One of the chosen sports no longer exists.');
    }
    return known.name;
  });
  db.transaction(() => {
    // Only what changes is written, so nothing else has to be sent.
    who.sportIds.filter((sport) => !sports.includes(sport))
      .forEach((sport) => db.delete('coach_sports', `${id}|${sport}`));
    new Set(sports).forEach((sport) => {
      if (!who.sportIds.includes(sport)) {
        db.insert('coach_sports', { user_id: id, sport_id: sport });
      }
    });
    audit(db, by, 'COACH_SPORTS',
      `Coach ${who.name} now looks after: ${names.join(', ') || 'no sports'}`);
  });
}
