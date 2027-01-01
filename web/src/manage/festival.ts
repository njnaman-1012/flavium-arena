import type { LocalDb } from '../data/localDb';
import { isAdmin, isFaculty, Problem, require, SETTINGS } from '../model/access';
import { festivalOf } from '../model/festival';
import { templateOf } from '../model/templates';
import { teamName } from '../model/words';
import { actor, audit, found, newId, same, type By } from './common';

// Branches, sports and the switches of Faculty: SqliteArenaRepository.java.

export function saveBranch(db: LocalDb, by: By, id: string | null, form: { name: string; code: string }):
string {
  const who = actor(db, by);
  require(isFaculty(who), who, 'add or edit branches');
  const [name, code] = [form.name.trim(), form.code.trim().toUpperCase()];
  if (!name) {
    throw new Problem('Branch name is required.');
  }
  if (!code || code.length > 8) {
    throw new Problem('Give the branch a short code of 1 to 8 characters, for example CE.');
  }
  if (db.all('branches').some((b) => b.id !== id && same(b.name, name))) {
    throw new Problem(`A branch named "${name}" already exists.`);
  }
  const key = id ?? newId();
  db.transaction(() => {
    if (id === null) {
      db.insert('branches', { id: key, name, code, active: 1 });
    } else {
      found(db.update('branches', id, { name, code }) || undefined, 'This branch');
      // Team names contain the branch name, so they are made again after a rename.
      for (const r of db.where('registrations', (row) => row.branch_id === id)) {
        const team = db.get('categories', String(r.category_id))?.type === 'TEAM';
        const now = teamName(name, Number(r.year), String(r.team_label));
        if (team && r.name !== now) {
          db.update('registrations', String(r.id), { name: now });
        }
      }
    }
    audit(db, by, id === null ? 'BRANCH_ADDED' : 'BRANCH_EDITED', `${name} (${code})`);
  });
  return key;
}

export function setBranchActive(db: LocalDb, by: By, id: string, active: boolean): void {
  const who = actor(db, by);
  require(isFaculty(who), who, `${active ? 'reactivate' : 'deactivate'} branches`);
  const branch = found(festivalOf(db).branch(id), 'This branch');
  if (!active && festivalOf(db).accounts().some((a) => a.role === 'CAPTAIN' && a.active
      && a.branchId === id)) {
    throw new Problem('This branch still has an active Branch CR. Deactivate or reassign the Branch '
      + 'CR first.');
  }
  db.transaction(() => {
    db.update('branches', id, { active: active ? 1 : 0 });
    audit(db, by, active ? 'BRANCH_REACTIVATED' : 'BRANCH_DEACTIVATED', branch.name);
  });
}

/** From the catalogue, with its name; only a custom sport is named freely. */
export function addSport(db: LocalDb, by: By, templateKey: string, form = { name: '', description: '' }):
string {
  const who = actor(db, by);
  require(isAdmin(who), who, 'add sports');
  const template = templateOf(templateKey);
  if (template.key !== templateKey) {
    throw new Problem('This sport is not in the catalogue.');
  }
  const name = template.key === 'custom' ? form.name.trim() : template.name;
  if (!name) {
    throw new Problem('Sport name is required.');
  }
  if (db.all('sports').some((s) => same(s.name, name))) {
    throw new Problem(`${name} has already been added. Open it to add more categories.`);
  }
  const id = newId();
  db.insert('sports', {
    id, name, description: form.description.trim() || template.description, template_key: template.key,
  });
  return id;
}

export function saveSport(db: LocalDb, by: By, id: string, form: { name: string; description: string }):
void {
  const who = actor(db, by);
  require(isAdmin(who), who, 'add or edit sports');
  const name = form.name.trim();
  if (!name) {
    throw new Problem('Sport name is required.');
  }
  if (db.all('sports').some((s) => s.id !== id && same(s.name, name))) {
    throw new Problem(`A sport named "${name}" already exists.`);
  }
  found(db.update('sports', id, { name, description: form.description.trim() }) || undefined,
    'This sport');
}

export function deleteSport(db: LocalDb, by: By, id: string): void {
  const who = actor(db, by);
  require(isAdmin(who), who, 'delete sports');
  if (db.all('categories').some((c) => c.sport_id === id)) {
    throw new Problem('This sport still has categories. Delete its categories first.');
  }
  db.delete('sports', id);
}

export function setSetting(db: LocalDb, by: By, name: string, on: boolean): void {
  const who = actor(db, by);
  require(isFaculty(who), who, 'change administrative settings');
  if (!Object.values<string>(SETTINGS).includes(name)) {
    throw new Problem('Unknown setting.');
  }
  db.transaction(() => {
    if (!db.update('settings', name, { value: on ? 1 : 0 })) {
      db.insert('settings', { name, value: on ? 1 : 0 });
    }
    audit(db, by, 'SETTING_CHANGED', `${name} switched ${on ? 'on' : 'off'}`);
  });
}
