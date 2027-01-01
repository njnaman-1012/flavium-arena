import { rulesInWords } from '../model/templates';
import type { Category } from '../model/types';
import {
  branchLine, formatLabel, hasHeats, isRace, memberCount, sizeText, typeLabel,
} from '../model/words';
import { showMessage } from './dialogs';
import { Cards, Gone, LinkCard, Nothing, Screen, Search, useFestival } from './parts';
import { useKept } from './router';
import { registrationSummary } from './words';

// A sport, a category and its teams: CategoriesActivity, CategoryDetailActivity and
// RegistrationsActivity.

export function SportPage({ id }: { id: string }) {
  const festival = useFestival();
  const sport = festival.sport(id);
  if (!sport) {
    return <Gone title="Categories" parent="/discover" />;
  }
  const categories = festival.categoriesOf(id);
  return (
    <Screen title={sport.name} parent="/discover">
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
  const category = useFestival().category(id);
  if (!category) {
    return <Gone title="Category" parent="/discover" />;
  }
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
    </Screen>
  );
}

export function Teams({ id }: { id: string }) {
  const festival = useFestival();
  const category = festival.category(id);
  const [query, setQuery] = useKept('search', '');
  if (!category) {
    return <Gone title="Teams" parent="/discover" />;
  }
  const wanted = query.trim().toLowerCase();
  const found = festival.registrations(id)
    .filter((r) => `${r.name} ${r.branchName}`.toLowerCase().includes(wanted));
  return (
    <Screen title={category.isTeam ? 'Teams' : 'Participants'} parent={`/category/${id}`} downloads>
      <Search hint="Search by branch or name" value={query} onChange={setQuery} />
      <Cards cards={found.map((r) => ({
        id: r.id, title: r.name, circle: r.branchCode || undefined,
        text: category.isTeam ? `${memberCount(r)} members` : branchLine(r),
        onClick: () => showMessage(registrationSummary(r, category.isTeam)),
      }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}
