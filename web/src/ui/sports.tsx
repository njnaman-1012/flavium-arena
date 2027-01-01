import { addSport, deleteSport, saveSport } from '../manage/festival';
import { deleteCategory } from '../manage/categories';
import {
  isAdmin, isCr, isStaff, managesSport, mayEdit, maySetLogo, seesPrivate, type Viewer,
} from '../model/access';
import { rulesInWords, TEMPLATES, type Template } from '../model/templates';
import type { Category, Registration, Sport } from '../model/types';
import {
  branchLine, formatLabel, hasHeats, isRace, memberCount, sizeText, typeLabel,
} from '../model/words';
import { ask, choose, showMessage, showToast } from './dialogs';
import { attempt, openForm, Refused, TextField } from './forms';
import {
  Cards, Choice, Gone, Link, LinkCard, Nothing, Screen, Search, useApp, useFestival, useViewer,
  type CardText,
} from './parts';
import { back, go, useKept } from './router';
import { sportPicture } from './sportPicture';
import { count, registrationSummary } from './words';

// The sports, one sport, a category and its teams: SportsActivity, SportCatalogueActivity,
// CategoriesActivity, CategoryDetailActivity and RegistrationsActivity.

interface SportText {
  name: string;
  description: string;
}

function sportForm(title: string, yes: string, hint: string, first: SportText,
  save: (form: SportText) => Promise<boolean>): void {
  openForm({
    title, yes, first, save,
    fields: (form, set) => (
      <>
        <TextField label="Sport name" placeholder={hint} value={form.name}
          onChange={(name) => set({ name })} />
        <TextField label="Short description (optional)" placeholder="Enter description"
          autoCapitalize="sentences" value={form.description}
          onChange={(description) => set({ description })} />
      </>
    ),
  });
}

export function Sports() {
  const app = useApp();
  const { festival, viewer, db, by } = app;
  const [query, setQuery] = useKept('search', '');
  const manages = isAdmin(viewer);
  const wanted = query.trim().toLowerCase();
  const found = festival.sports().filter((s) => s.name.toLowerCase().includes(wanted));
  const options = (sport: Sport) => choose(sport.name,
    [{ id: 'edit', label: 'Rename or describe' }, { id: 'delete', label: 'Delete' }], (chosen) => {
      if (chosen === 'edit') {
        sportForm('Edit sport', 'Save', 'For example: Football', sport,
          (form) => attempt(app, () => saveSport(db, by, sport.id, form)));
      } else {
        void ask({ text: `Delete ${sport.name}?` }).then((yes) =>
          yes && attempt(app, () => deleteSport(db, by, sport.id)));
      }
    });
  return (
    <Screen title="Sports" parent="/more"
      footer={manages && <Link to="/sports/add" className="button">Add sport</Link>}>
      {manages && <p className="body">Tap a sport to see its categories. Long-press to edit or delete.</p>}
      <Search hint="Search sports" value={query} onChange={setQuery} />
      <Cards cards={found.map((s) => ({
        id: s.id, to: `/sport/${s.id}`, title: s.name, text: s.description, picture: sportPicture(s.name),
        badge: count(festival.categoriesOf(s.id).length, 'category', 'categories'),
        onHold: manages ? () => options(s) : undefined,
      }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}

export function AddSport() {
  const app = useApp();
  const { festival, viewer, db, by } = app;
  const [query, setQuery] = useKept('search', '');
  if (!isAdmin(viewer)) {
    return <Refused text="Only Faculty and Cores can add sports." parent="/sports" />;
  }
  const wanted = query.trim().toLowerCase();
  const added = new Set(festival.sports().map((s) => s.name.toLowerCase()));
  const found = TEMPLATES.filter((t) => `${t.name} ${t.description}`.toLowerCase().includes(wanted));
  const add = async (template: Template, form?: SportText) => {
    let id = '';
    const done = await attempt(app, () => { id = addSport(db, by, template.key, form); });
    if (done) {
      go(`/sport/${id}`, true);
      showToast('Sport added. Now add its categories.');
    }
    return done;
  };
  const chosen = (template: Template) => {
    if (template.key === 'custom') {
      sportForm('Custom sport', 'Add', 'For example: Kabaddi', { name: '', description: '' },
        (form) => add(template, form));
    } else {
      void ask({ text: `Add ${template.name} to the festival?`, icon: 'plus', danger: false,
        yes: `Add ${template.name}` }).then((yes) => yes && add(template));
    }
  };
  return (
    <Screen title="Add a sport" parent="/sports">
      <p className="body">Choose a sport. Its usual settings are loaded for you and can be changed for each
        category.</p>
      <Search hint="Search the catalogue" value={query} onChange={setQuery} />
      <Cards cards={found.map((t) => ({
        id: t.key, title: t.name, text: t.description, onClick: () => chosen(t),
        badge: t.key !== 'custom' && added.has(t.name.toLowerCase()) ? 'Added' : undefined,
        picture: t.key === 'custom' ? '/pictures/medal.svg' : sportPicture(t.name),
      }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}

export function SportPage({ id }: { id: string }) {
  const viewer = useViewer();
  const festival = useFestival();
  const sport = festival.sport(id);
  if (!sport) {
    return <Gone title="Categories" parent="/discover" />;
  }
  const categories = festival.categoriesOf(id);
  return (
    <Screen title={sport.name} parent="/discover"
      footer={managesSport(viewer, id)
        && <Link to={`/sport/${id}/add`} className="button">Add category</Link>}>
      <Cards cards={categories.map((c) => ({
        id: c.id, to: `/category/${c.id}`, title: c.name, badge: formatLabel(c),
        text: `${typeLabel(c)}, ${sizeText(c)}${c.deadline ? `\nRegister by ${c.deadline}` : ''}`,
      }))} />
      {categories.length === 0 && <Nothing />}
    </Screen>
  );
}

function describe(c: Category): string {
  return [`Registration deadline: ${c.deadline || 'none'}`,
    ...rulesInWords(c.sport.templateKey, c.rules) ?? [
      `Type: ${typeLabel(c)} (${sizeText(c)})`,
      `Format: ${formatLabel(c)}`,
      `Points: win ${c.ptsWin}, draw ${c.ptsDraw}, loss ${c.ptsLoss}`,
    ]].join('\n');
}

export function CategoryPage({ id }: { id: string }) {
  const app = useApp();
  const category = app.festival.category(id);
  if (!category) {
    return <Gone title="Category" parent="/discover" />;
  }
  const remove = async () => {
    if (await ask({ text: 'Delete this category?' })
      && await attempt(app, () => deleteCategory(app.db, app.by, id))) {
      showToast('Category deleted');
      back(`/sport/${category.sport.id}`);
    }
  };
  const at = `/category/${id}`;
  return (
    <Screen title="Category" parent={`/sport/${category.sport.id}`} downloads>
      <h2 className="page-title">{category.name}</h2>
      <p className="grey-card">{describe(category)}</p>
      <LinkCard to={`${at}/teams`} picture="medal" title="Teams and participants"
        text="See who has registered" />
      {isRace(category)
        ? <LinkCard to={`${at}/rounds`} picture="trophy" text="Schedule, entrants, results and positions"
          title={hasHeats(category) ? 'Heats and final' : 'Final and results'} />
        : <LinkCard to={`${at}/fixtures`} picture="trophy" title="Fixtures and scores"
          text="Schedule, live scores and results" />}
      <LinkCard to={`/standings/${id}`} picture="board" {...(isRace(category)
        ? { title: 'Placings and medals', text: 'Result of the final' }
        : category.isKnockout
          ? { title: 'Knockout rounds and medals', text: 'Who went through, round by round' }
          : { title: 'Points table and medals', text: 'Standings from finalised results' })} />
      {managesSport(app.viewer, category.sport.id) && (
        <div className="manage">
          <Link to={`${at}/edit`} className="button soft">Edit category settings</Link>
          <button type="button" className="button danger" onClick={() => void remove()}>Delete category</button>
        </div>
      )}
    </Screen>
  );
}

/** A tap opens the form of somebody who may change something in it, and the details otherwise. */
export function registrationCard(viewer: Viewer, r: Registration, team: boolean, organiser: boolean):
CardText & { id: string } {
  return {
    id: r.id, title: r.name, badge: organiser ? r.status : undefined,
    ...(mayEdit(viewer, r) || maySetLogo(viewer, r) ? { to: `/registration/${r.id}` }
      : { onClick: () => showMessage(registrationSummary(r, team, organiser)) }),
  };
}

const STATUSES: [string, string][] = [['', 'All statuses'], ['PENDING', 'Pending'],
  ['APPROVED', 'Approved'], ['REJECTED', 'Rejected']];

export function Teams({ id }: { id: string }) {
  const festival = useFestival();
  const viewer = useViewer();
  const [status, setStatus] = useKept('status', '');
  const category = festival.category(id);
  const [query, setQuery] = useKept('search', '');
  if (!category) {
    return <Gone title="Teams" parent="/discover" />;
  }
  const wanted = query.trim().toLowerCase();
  const manages = managesSport(viewer, category.sport.id);
  const seesStatus = isStaff(viewer) || manages || isCr(viewer);
  const found = festival.registrationsFor(viewer, { category: id })
    .filter((r) => (!seesStatus || status === '' || r.status === status)
      && `${r.name} ${r.branchName}`.toLowerCase().includes(wanted));
  return (
    <Screen title={category.isTeam ? 'Teams' : 'Participants'} parent={`/category/${id}`} downloads
      footer={(manages || isCr(viewer)) && (
        <Link to={`/category/${id}/register`} className="button">
          {category.isTeam ? 'Register a team' : 'Register a participant'}
        </Link>
      )}>
      <Search hint="Search by branch or name" value={query} onChange={setQuery} />
      {seesStatus && <Choice label="Which registrations" value={status} options={STATUSES} onChange={setStatus} />}
      <Cards cards={found.map((r) => ({
        ...registrationCard(viewer, r, category.isTeam, seesPrivate(viewer, category.sport.id, r.branchId)),
        circle: r.branchCode || undefined,
        text: category.isTeam ? `${memberCount(r)} members` : branchLine(r),
      }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}
