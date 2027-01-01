import { isFaculty, mayRegister, seesPrivate } from '../model/access';
import { type Festival } from '../model/festival';
import type { Category, Engine, Match } from '../model/types';
import { branchLine, hasScore, isRace, memberCount, sideShort, winner } from '../model/words';
import { medalsFor, type MedalWin } from '../scoring/medals';
import { difference, type StandingRow } from '../scoring/standings';
import { entryBadge } from '../scoring/summary';
import { choose, showMessage } from './dialogs';
import { Cards, Choice, Gone, Link, MedalLine, Nothing, Screen, useFestival, useViewer } from './parts';
import { go, useKept } from './router';
import { registrationCard } from './sports';
import { sportPicture } from './sportPicture';
import { count, knockoutCard, matchCard, medalCard } from './words';

// Medals, standings and branches: MedalsActivity, StandingsActivity, BranchesActivity and
// BranchPageActivity.

const medalCards = (wins: MedalWin[]) =>
  wins.map((win, i) => ({ id: `${i} ${win.who.id}`, ...medalCard(win) }));

export function MedalTable() {
  const festival = useFestival();
  const wins = festival.medals();
  return (
    <Screen title="Medal table" parent="/more" downloads>
      <p className="body">Branches are ranked by gold medals, then silver, then bronze. Only official
        results count.</p>
      <p className="medal-heads" aria-hidden="true"><span>G</span><span>S</span><span>B</span></p>
      {festival.medalTable().map((row) =>
        <MedalLine key={row.branch.id} row={row} to={`/branch/${row.branch.id}`} />)}
      <h2 className="medals-won">Medals won</h2>
      {wins.length === 0 && (
        <p className="body">No medals have been decided yet. They appear here as soon as a final
          result is made official.</p>
      )}
      <Cards cards={medalCards(wins)} />
    </Screen>
  );
}

export function Standings({ id: first }: { id: string }) {
  const festival = useFestival();
  const [id, setId] = useKept('category', first);
  const category = festival.category(id);
  if (!category) {
    return <Gone title="Standings" parent="/discover" />;
  }
  return (
    <Screen title="Standings" parent={`/category/${first}`} downloads>
      <Choice label="Category" value={id} onChange={setId}
        options={festival.categories().map((c) => [c.id, `${c.sport.name}: ${c.name}`])} />
      {isRace(category) ? <Placings festival={festival} category={category} />
        : category.isKnockout ? <Knockout festival={festival} category={category} />
          : <League festival={festival} category={category} />}
    </Screen>
  );
}

interface Part {
  festival: Festival;
  category: Category;
}

/** The medals of the category, or when they are decided. */
function medalText({ festival, category }: Part): string {
  if (medalsFor(category.rules.get('medals')) === 0) {
    return 'This category awards no medals.';
  }
  const wins = festival.medals(category.id);
  if (wins.length === 0) {
    return `Medals are decided ${isRace(category) ? 'when the results of the final are made official'
      : category.isKnockout ? 'by the fixture named "Final"; bronze goes to the winner of a '
        + '"Third place" fixture' : 'when every fixture of the league is final'}.`;
  }
  return wins.map(({ medal, who }) => `${medal}: ${who.name}`
    + (memberCount(who) === 0 && who.branchCode ? ` (${who.branchCode})` : '')).join('\n');
}

function Top({ note, ...part }: Part & { note: string }) {
  return <><p className="body">{note}</p><p className="soft-card">{medalText(part)}</p></>;
}

interface Column {
  head: string;
  value: (row: StandingRow) => number | string;
}

const PLAYED: Column = { head: 'P', value: (r) => r.played };
const WON: Column = { head: 'W', value: (r) => r.won };
const DRAWN: Column = { head: 'D', value: (r) => r.drawn };
const LOST: Column = { head: 'L', value: (r) => r.lost };
const DIFFERENCE: Column = {
  head: '+/-', value: (r) => `${difference(r) > 0 ? '+' : ''}${difference(r)}`,
};
const POINTS: Column = { head: 'Pts', value: (r) => r.points };

const TABLES: Partial<Record<Engine, { legend: string; columns: Column[] }>> = {
  SETS: { legend: 'L lost, +/- sets won minus sets lost', columns: [PLAYED, WON, LOST, DIFFERENCE, POINTS] },
  CRICKET: { legend: 'L lost, T tied', columns: [PLAYED, WON, LOST, { ...DRAWN, head: 'T' }, POINTS] },
  RESULT: { legend: 'D drawn, L lost', columns: [PLAYED, WON, DRAWN, LOST, POINTS] },
  SCORE: { legend: 'D drawn, L lost, +/- scored minus conceded',
    columns: [PLAYED, WON, DRAWN, LOST, DIFFERENCE, POINTS] },
};

function League({ festival, category }: Part) {
  const { legend, columns } = TABLES[category.engine] ?? TABLES.SCORE!;
  const rows = festival.standings(category);
  const wide = (c: Column) => (c === DIFFERENCE ? 'wide' : c === POINTS ? 'wide points' : '');
  return (
    <>
      <Top festival={festival} category={category} note={'League table. Only finalised results count.\n'
        + `P played, W won, ${legend}, Pts league points (win ${category.ptsWin}, draw `
        + `${category.ptsDraw}, loss ${category.ptsLoss}).`} />
      {rows.length === 0 ? <p className="body">No approved teams or participants yet.</p> : (
        <table>
          <thead>
            <tr>
              <th className="place"><span className="unseen">Place</span></th>
              <th><span className="unseen">Name</span></th>
              {columns.map((c) => <th key={c.head} className={wide(c)}>{c.head}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.who.id}>
                <td className="place">{i + 1}</td>
                <th scope="row"><span>{row.who.name + (row.detail ? `\n${row.detail}` : '')}</span></th>
                {columns.map((c) => <td key={c.head} className={wide(c)}>{c.value(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Knockout({ festival, category }: Part) {
  const rounds = new Map<string, Match[]>();
  for (const match of festival.matches(category.id)) {
    const name = match.round.trim() || 'Fixtures';
    rounds.set(name, [...rounds.get(name) ?? [], match]);
  }
  const through = (m: Match) => {
    const won = m.isFinal ? winner(m) : null;
    return won && sideShort(m[won]);
  };
  return (
    <>
      <Top festival={festival} category={category}
        note="Knockout. The winner of each fixture goes through to the next round." />
      {rounds.size === 0 && <p className="body">No fixtures have been scheduled yet.</p>}
      {[...rounds].map(([name, matches]) => (
        <section key={name}>
          <h3>{name}</h3>
          <Cards cards={matches.map((m) => ({ id: m.id, ...knockoutCard(m, through(m)) }))} />
        </section>
      ))}
    </>
  );
}

/** The result of the final of a race or throw. */
function Placings({ festival, category }: Part) {
  const final = festival.rounds(category.id).findLast((r) => !r.isHeat);
  const note = !final ? 'Placings of the final.' : final.isFinal ? 'Official placings of the final.'
    : 'Placings of the final. They are provisional until the results are made official (status: '
      + `${final.status}).`;
  const entries = final ? festival.entries(final.id) : [];
  return (
    <>
      <Top festival={festival} category={category} note={note} />
      <Cards cards={entries.map((e) => ({
        id: e.id, to: `/round/${final!.id}`, title: e.who.name,
        text: memberCount(e.who) > 0 ? '' : branchLine(e.who),
        badge: entryBadge(category.engine === 'MEASURED', e),
        circle: e.position === null ? '-' : String(e.position),
      }))} />
      {!final && <p className="body">The final has not been scheduled yet. Heats are listed under
        &quot;Heats and final&quot; on the category page.</p>}
      {final && entries.length === 0 && <p className="body">Nobody has been entered in the final yet.</p>}
    </>
  );
}

export function Branches() {
  const festival = useFestival();
  const viewer = useViewer();
  const manages = isFaculty(viewer);
  const all = festival.branches();
  const branches = [...all.filter((b) => b.active), ...all.filter((b) => !b.active && manages)];
  return (
    <Screen title="Branches" parent="/more" downloads
      footer={manages && <Link to="/branches/add" className="button">Add branch</Link>}>
      <p className="body intro">{manages ? 'Tap a branch to view it, or use Edit to manage it.'
        : 'Tap a branch to see its teams, fixtures and results.'}</p>
      <Cards cards={branches.map((b) => ({
        id: b.id, to: `/branch/${b.id}`, title: b.name, circle: b.code || undefined,
        text: count(festival.registrationsFor(viewer, { branch: b.id }).length, 'registration', 'registrations'),
        badge: b.active ? undefined : 'Removed', edit: manages ? `/branch/${b.id}/edit` : undefined,
      }))} />
      {branches.length === 0 && <Nothing />}
    </Screen>
  );
}

/** Won, drawn and lost. A match between two entries of the same branch counts for neither. */
function record(branch: string, matches: Match[]): string {
  let [won, drawn, lost] = [0, 0, 0];
  for (const m of matches) {
    const isA = m.a.branchId === branch;
    if (!m.isFinal || !hasScore(m) || (isA && m.b.branchId === branch)) {
      continue;
    }
    const lead = isA ? m.scoreA - m.scoreB : m.scoreB - m.scoreA;
    if (lead > 0) {
      won++;
    } else if (lead < 0) {
      lost++;
    } else {
      drawn++;
    }
  }
  return `Final results: ${won} won, ${drawn} drawn, ${lost} lost`;
}

export function BranchPage({ id }: { id: string }) {
  const festival = useFestival();
  const viewer = useViewer();
  const branch = festival.branch(id);
  if (!branch) {
    return <Gone title="Branch" parent="/branches" />;
  }
  const entries = festival.registrationsFor(viewer, { branch: id });
  const approved = entries.filter((r) => r.approved);
  const organiser = seesPrivate(viewer, null, id);
  const waiting = entries.filter((r) => r.status === 'PENDING').length;
  const matches = festival.matchesOfBranch(id);
  const medals = festival.medals().filter((win) => win.who.branchId === id);
  const chooseCategory = () => {
    const categories = festival.categories();
    if (categories.length === 0) {
      showMessage('No categories have been added yet.');
    } else {
      choose('Register in', categories.map((c) => ({ id: c.id, label: `${c.sport.name}: ${c.name}` })),
        (category) => go(`/category/${category}/register/${id}`));
    }
  };
  const won = (medal: string) => medals.filter((win) => win.medal === medal).length;
  return (
    <Screen title="Branch" parent="/branches" downloads>
      <h2 className="page-title">{branch.name}</h2>
      <p className="soft-card">{[
        `Approved entries: ${approved.length}`,
        ...(organiser ? [`Waiting for approval: ${waiting}`,
          `Rejected: ${entries.length - approved.length - waiting}`] : []),
        `Sports taking part in: ${new Set(approved.map((r) => r.category.sport.id)).size}`,
        `Fixtures still to be decided: ${matches.filter((m) => !m.isFinal).length}`,
        record(id, matches),
        `Medals: ${won('Gold')} gold, ${won('Silver')} silver, ${won('Bronze')} bronze`,
        ...(branch.active ? [] : ['This branch is deactivated.']),
      ].join('\n')}</p>
      {branch.active && mayRegister(viewer, '', id) && (
        <button type="button" className="button first" onClick={chooseCategory}>
          Register a team or participant
        </button>
      )}
      {medals.length > 0 && <><h2>Medals</h2><Cards cards={medalCards(medals)} /></>}
      <h2>Teams and participants</h2>
      <Cards cards={entries.map((r) => ({
        ...registrationCard(viewer, r, memberCount(r) > 0, organiser),
        text: `${r.category.sport.name}, ${r.category.name}`, picture: sportPicture(r.category.sport.name),
      }))} />
      {entries.length === 0 && <p className="body">This branch has no registrations to show yet.</p>}
      <h2>Fixtures and results</h2>
      <Cards cards={matches.map((m) => ({ id: m.id, ...matchCard(m) }))} />
      {matches.length === 0 && <p className="body">No fixtures involve this branch yet.</p>}
    </Screen>
  );
}
