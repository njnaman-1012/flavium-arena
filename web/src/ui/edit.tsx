import { useState } from 'react';
import { rulesToEdit, saveCategory } from '../manage/categories';
import { today } from '../manage/common';
import { saveBranch, setBranchActive } from '../manage/festival';
import { saveFixture, TBD } from '../manage/fixtures';
import { deleteRegistration, saveRegistration, setStatus } from '../manage/registrations';
import { isCr, isFaculty, managesSport, mayEdit, mayRegister, maySetLogo } from '../model/access';
import { RuleSet } from '../model/rules';
import { isShown, templateOf, type Field } from '../model/templates';
import type { Category, Match, Registration, Sport } from '../model/types';
import { sideText, sizeText, typeLabel, yearInName } from '../model/words';
import { ask, showMessage, showToast } from './dialogs';
import {
  attempt, Refused, SelectField, SwitchField, TextField, useRecord, WhenField,
} from './forms';
import { Icon } from './Icon';
import { Gone, Screen, useApp } from './parts';
import { back } from './router';

// The screens that add or change one thing: BranchEditActivity, CategoryEditActivity,
// RegistrationEditActivity and FixtureEditActivity.

/** Keeps the values of a form, and changes some of them. */
function useForm<T>(first: () => T): [T, (change: Partial<T>) => void] {
  const [form, setForm] = useState(first);
  return [form, (change) => setForm((before) => ({ ...before, ...change }))];
}

/** One tap saves once, also when the finger is faster than the phone. */
function SaveButton({ text = 'Save', save }: { text?: string; save: () => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  return (
    <button type="button" className="button" disabled={saving}
      onClick={() => { setSaving(true); void save().finally(() => setSaving(false)); }}>{text}</button>
  );
}

const only = <T extends { id: string }>(list: T[], id: string | null | undefined): string =>
  (list.some((item) => item.id === id) ? id! : '');

// ------------------------------------------------------------------ a branch

export function BranchForm({ id }: { id: string | null }) {
  const app = useApp();
  const { db, by, festival } = app;
  const branch = id === null ? undefined : festival.branch(id);
  const [form, set] = useForm(() => ({ name: branch?.name ?? '', code: branch?.code ?? '' }));
  const carefully = useRecord('branches', id);
  if (!isFaculty(app.viewer)) {
    return <Refused text="Only Faculty can manage branches." parent="/branches" />;
  }
  if (id !== null && !branch) {
    return <Gone title="Edit branch" parent="/branches" />;
  }
  const save = () => carefully(async () => {
    if (await attempt(app, () => saveBranch(db, by, id, form))) {
      showToast(id === null ? 'Branch added' : 'Branch saved');
      back('/branches');
    }
  });
  const remove = async () => {
    if (await ask({ yes: 'Remove branch', text: `Remove ${branch!.name}?\n\nIt will no longer be listed `
      + 'with the active branches or in the medal table, and new teams cannot register for it. Its '
      + 'existing registrations, fixtures and results are kept, not deleted, and you can restore the '
      + 'branch later.' })
      && await attempt(app, () => setBranchActive(db, by, id!, false))) {
      showToast('Branch removed');
      back('/branches');
    }
  };
  const restore = async () => {
    if (await attempt(app, () => setBranchActive(db, by, id!, true))) {
      showToast('Branch restored');
    }
  };
  return (
    <Screen title={id === null ? 'Add branch' : 'Edit branch'} parent="/branches">
      {branch && !branch.active && (
        <p className="body">This branch has been removed. Its registrations, fixtures and results are kept.
          Restore it to make it active again.</p>
      )}
      <TextField label="Branch name" placeholder="For example: Computer Engineering" value={form.name}
        onChange={(name) => set({ name })} />
      <TextField label="Short code" placeholder="For example: CE" value={form.code} maxLength={8}
        autoCapitalize="characters" onChange={(code) => set({ code })} />
      <div className="manage">
        <SaveButton text="Save changes" save={save} />
        {branch?.active && (
          <button type="button" className="button danger" onClick={() => void remove()}>Remove branch</button>
        )}
        {branch && !branch.active && (
          <button type="button" className="button soft" onClick={() => void restore()}>Restore branch</button>
        )}
      </div>
    </Screen>
  );
}

// ------------------------------------------------------------------ a category and its rules

export function CategoryForm({ id, sport }: { id?: string; sport?: string }) {
  const { festival, viewer } = useApp();
  const category = id === undefined ? undefined : festival.category(id);
  const of = category?.sport ?? (sport === undefined ? undefined : festival.sport(sport));
  const parent = category ? `/category/${category.id}` : of ? `/sport/${of.id}` : '/discover';
  if (!of) {
    return <Gone title="Category" parent={parent} />;
  }
  if (!managesSport(viewer, of.id)) {
    return <Refused parent={parent}
      text="Only Faculty, Cores and the Coach of this sport can change categories." />;
  }
  return <CategoryFields sport={of} category={category} parent={parent} />;
}

/** As the form shows them: a choice that the list does not have becomes its first one. */
function shownRules(fields: Field[], rules: RuleSet): RuleSet {
  return new RuleSet().with(fields.map((f) => {
    const value = rules.get(f.key, f.default);
    return [f.key, f.type === 'choice' && !f.options!.includes(value) ? f.options![0]!
      : f.type === 'toggle' ? (value === 'Yes' ? 'Yes' : 'No') : value];
  }));
}

function CategoryFields({ sport, category, parent }: {
  sport: Sport; category: Category | undefined; parent: string;
}) {
  const app = useApp();
  const template = templateOf(sport.templateKey);
  const { fields, presets } = template;
  const start = (preset: number) => shownRules(fields,
    template.defaults().with(Object.entries(presets[preset]?.values ?? {})));
  const [form, set] = useForm(() => ({
    preset: -1, name: category?.name ?? '', deadline: category?.deadline ?? '',
    rules: category ? shownRules(fields, rulesToEdit(category)) : start(-1),
  }));
  const carefully = useRecord('categories', category?.id ?? null);
  const choosePreset = (preset: number) => {
    const suggested = presets[form.preset]?.name ?? '';
    const typed = form.name.trim();
    set({ preset, rules: start(preset),
      ...(typed === '' || typed === suggested ? { name: presets[preset]?.name ?? '' } : {}) });
  };
  const save = () => carefully(async () => {
    const rules = new RuleSet().with(form.rules.entries().map(([key, value]) => [key, value.trim()]));
    if (await attempt(app, () => saveCategory(app.db, app.by,
      category ? { id: category.id } : { sport: sport.id }, { ...form, rules }))) {
      showToast('Category saved');
      back(parent);
    }
  });
  return (
    <Screen title={category ? 'Edit category' : 'Add category'} parent={parent}
      footer={<SaveButton save={save} />}>
      <p className="body">{`${sport.name}. ${template.source}`}</p>
      {!category && presets.length > 0 && (
        <SelectField label="Start from" value={String(form.preset)}
          onChange={(value) => choosePreset(Number(value))}
          options={[['-1', 'My own category'], ...presets.map((p, i) => [String(i), p.name] as const)]} />
      )}
      <TextField label="Category name" placeholder="Enter the category name" value={form.name}
        onChange={(name) => set({ name })} />
      <WhenField kind="date" label="Registration deadline" placeholder="Tap to choose a date"
        value={form.deadline} onChange={(deadline) => set({ deadline })} other={{ text: 'Clear', value: '' }} />
      <h2 className="rules">Rules for this category</h2>
      {fields.filter((field) => isShown(field, form.rules, fields)).map((field) => (
        <RuleField key={field.key} field={field} value={form.rules.get(field.key)}
          onChange={(value) => set({ rules: form.rules.with([[field.key, value]]) })} />
      ))}
    </Screen>
  );
}

function RuleField({ field: { type, label, hint, options }, value, onChange }: {
  field: Field; value: string; onChange: (value: string) => void;
}) {
  const common = { label, hint, value, onChange };
  switch (type) {
    case 'choice':
      return <SelectField {...common} options={options!.map((option) => [option, option])} />;
    case 'toggle':
      return <SwitchField label={label} hint={hint} on={value === 'Yes'}
        onChange={(on) => onChange(on ? 'Yes' : 'No')} />;
    case 'number':
      return <TextField {...common} inputMode="numeric" />;
  }
  return <TextField {...common} autoCapitalize="sentences" />;
}

// ------------------------------------------------------------------ a team or a participant

export function RegistrationForm({ id, category: inCategory, branch }: {
  id?: string; category?: string; branch?: string;
}) {
  const { festival, viewer } = useApp();
  const before = id === undefined ? undefined : festival.registration(id);
  const category = before?.category ?? (inCategory === undefined ? undefined : festival.category(inCategory));
  const title = id === undefined ? 'New registration' : 'Registration';
  const parent = category ? `/category/${category.id}/teams` : '/discover';
  if (!category) {
    return <Gone title={title} parent={parent} />;
  }
  const branchId = before ? before.branchId : isCr(viewer) ? viewer!.branchId : branch ?? null;
  const all = before ? mayEdit(viewer, before) : mayRegister(viewer, category.sport.id, branchId);
  if (!all && !(before && maySetLogo(viewer, before))) {
    return <Refused text="You cannot change this registration." parent={parent} />;
  }
  return <RegistrationFields {...{ title, parent, category, before, branchId, all }} />;
}

const YEARS = [1, 2, 3, 4].map((year) => [String(year), `Year ${year}`] as const);

function RegistrationFields({ title, parent, category, before, branchId, all }: {
  title: string; parent: string; category: Category; before: Registration | undefined;
  branchId: string | null;
  /** False when only the logo may be changed. */
  all: boolean;
}) {
  const app = useApp();
  const { db, by, festival, viewer } = app;
  const cr = isCr(viewer);
  const branches = festival.branches().filter((b) =>
    (cr ? b.id === viewer!.branchId : b.active || b.id === before?.branchId));
  const [form, set] = useForm(() => ({
    branchId: only(branches, branchId) || (branches[0]?.id ?? ''),
    year: before && before.year >= 1 && before.year <= 4 ? before.year : 1,
    name: before?.name ?? '', teamLabel: before?.teamLabel ?? '', contactName: before?.captain ?? '',
    contactPhone: before?.phone ?? '', members: before?.members ?? '',
  }));
  const carefully = useRecord('registrations', before?.id ?? null);
  const says = yearInName(branches.find((b) => b.id === form.branchId)?.name ?? '');
  const manages = managesSport(viewer, category.sport.id);
  const save = () => carefully(async () => {
    if (branches.length === 0) {
      showMessage('There is no active branch to register for.');
    } else if (await attempt(app, () => saveRegistration(db, by,
      before ? { id: before.id } : { category: category.id }, { ...form, year: says || form.year }))) {
      showToast('Registration saved');
      back(parent);
    }
  });
  const decide = (status: 'APPROVED' | 'REJECTED') => () => void carefully(async () => {
    if (await attempt(app, () => setStatus(db, by, before!.id, status))) {
      showToast(`Registration ${status.toLowerCase()}`);
    }
  });
  const remove = async () => {
    if (await ask({ text: 'Delete this registration?' })
      && await attempt(app, () => deleteRegistration(db, by, before!.id))) {
      showToast('Registration deleted');
      back(parent);
    }
  };
  return (
    <Screen title={title} parent={parent} footer={all && <SaveButton save={save} />}>
      <p className="body">{`${category.name}: ${typeLabel(category)}, ${sizeText(category)}`
        + (category.deadline ? `. Register by ${category.deadline}` : '')}</p>
      <p className="badge state">Status: {before?.status ?? 'PENDING'}</p>
      {!all && (
        <p className="provisional">This registration is approved, so only its logo can be changed here. Ask a
          Core or Faculty for any other change.</p>
      )}
      <SelectField label="Branch" value={form.branchId} disabled={!all || cr}
        onChange={(value) => set({ branchId: value })} options={branches.map((b) => [b.id, b.name])} />
      <SelectField label={says ? 'Academic year (from the branch)' : 'Academic year'} options={YEARS}
        value={String(says || form.year)} disabled={!all || says !== 0}
        onChange={(year) => set({ year: Number(year) })} />
      {category.isTeam
        ? <TextField label="Team label (only if this branch enters a second team)" disabled={!all}
          placeholder="For example: Team B" value={form.teamLabel}
          onChange={(teamLabel) => set({ teamLabel })} />
        : <TextField label="Participant name" placeholder="Enter the participant's name" disabled={!all}
          value={form.name} onChange={(name) => set({ name })} />}
      <TextField label="Team captain or contact person" placeholder="Enter contact name" disabled={!all}
        value={form.contactName} onChange={(contactName) => set({ contactName })} />
      <TextField label="Contact phone (never shown to the public)" placeholder="Enter phone number"
        inputMode="tel" disabled={!all} value={form.contactPhone}
        onChange={(contactPhone) => set({ contactPhone })} />
      {category.isTeam && (
        <TextField label="Team members, one name per line" placeholder="Member names" lines={4} disabled={!all}
          value={form.members} onChange={(members) => set({ members })} />
      )}
      <div className="field">
        <strong>Team logo (optional)</strong>
        <div className="logo-row">
          <span className="round" aria-hidden="true"><Icon name="users" /></span>
          <button type="button" className="button soft small" onClick={logosComeLater}>Choose a picture</button>
        </div>
      </div>
      {before && (
        <div className="manage">
          {manages && !before.approved && (
            <button type="button" className="button soft" onClick={decide('APPROVED')}>Approve</button>
          )}
          {manages && before.status !== 'REJECTED' && (
            <button type="button" className="button soft" onClick={decide('REJECTED')}>Reject</button>
          )}
          {all && (
            <button type="button" className="button danger" onClick={() => void remove()}>
              Delete registration
            </button>
          )}
        </div>
      )}
    </Screen>
  );
}

/** The server does not accept pictures yet: that comes with version 2.1 of the Android app. */
const logosComeLater = () => showMessage('Logos are not in the web app yet. The Android app has them.');

// ------------------------------------------------------------------ a fixture

export function FixtureForm({ id, category: inCategory }: { id?: string; category?: string }) {
  const { festival, viewer } = useApp();
  const before = id === undefined ? undefined : festival.match(id);
  const category = before?.category ?? (inCategory === undefined ? undefined : festival.category(inCategory));
  const parent = before ? `/match/${before.id}` : category ? `/category/${category.id}/fixtures` : '/matches';
  if (!category) {
    return <Gone title={id === undefined ? 'Add fixture' : 'Edit fixture'} parent={parent} />;
  }
  if (!managesSport(viewer, category.sport.id)) {
    return <Refused text="You cannot change this fixture." parent={parent} />;
  }
  if (festival.registrations(category.id).length < 2) {
    return <Refused text="Approve at least two registrations before adding a fixture." parent={parent} />;
  }
  return <FixtureFields category={category} before={before} parent={parent} />;
}

function FixtureFields({ category, before, parent }: {
  category: Category; before: Match | undefined; parent: string;
}) {
  const app = useApp();
  const teams = app.festival.registrations(category.id);
  const scorers = app.festival.accounts().filter((a) => a.active && a.role === 'ASOO_CORE');
  const [form, set] = useForm(() => ({
    a: only(teams, before?.a.id) || teams[0]!.id,
    b: before ? only(teams, before.b.id) || teams[0]!.id : teams[1]!.id,
    date: before?.date ?? today(), time: before?.time ?? '16:00', venue: before?.venue ?? '',
    round: before?.round ?? '', assignedTo: only(scorers, before?.assignedTo), liveLink: before?.liveLink ?? '',
  }));
  const [version] = useState(before?.version ?? 0);
  useRecord('matches', before?.id ?? null);
  const sides = teams.map((team) => [team.id, sideText(team)] as const);
  const save = async () => {
    if (await attempt(app, () => saveFixture(app.db, app.by,
      before ? { id: before.id, version } : { category: category.id },
      { ...form, assignedTo: form.assignedTo || null }))) {
      showToast('Fixture saved');
      back(parent);
    }
  };
  return (
    <Screen title={before ? 'Edit fixture' : 'Add fixture'} parent={parent} footer={<SaveButton save={save} />}>
      <SelectField label="First team or participant" value={form.a} options={sides}
        onChange={(a) => set({ a })} />
      <SelectField label="Second team or participant" value={form.b} options={sides}
        onChange={(b) => set({ b })} />
      <div className="beside">
        <WhenField kind="date" label="Date" placeholder="Tap to choose" value={form.date}
          onChange={(date) => set({ date })} other={{ text: TBD, value: TBD }} />
        <WhenField kind="time" label="Time" placeholder="Tap to choose" value={form.time}
          onChange={(time) => set({ time })} other={{ text: 'Clear', value: '' }} />
      </div>
      <TextField label="Venue" placeholder="Enter venue" value={form.venue}
        onChange={(venue) => set({ venue })} />
      <TextField label="Round or stage" placeholder="For example: League Round 1, Semi-final"
        value={form.round} onChange={(round) => set({ round })} />
      <SelectField label="Asoo Core assigned to this match" value={form.assignedTo}
        options={[['', 'Not assigned'], ...scorers.map((a) => [a.id, a.name] as const)]}
        onChange={(assignedTo) => set({ assignedTo })} />
      {category.engine === 'CRICKET' && (
        <TextField label="CricHeroes match link (optional)" placeholder="https://cricheroes.com/..."
          inputMode="url" autoCapitalize="none" value={form.liveLink}
          onChange={(liveLink) => set({ liveLink })} hint={'Create the match in CricHeroes, copy its link and '
            + 'paste it here. The match screen then shows an Open Live Score button.'} />
      )}
    </Screen>
  );
}
