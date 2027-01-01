import { useState, useSyncExternalStore } from 'react';
import type { Cloud } from '../cloud/cloud';
import { isAdmin, isAsooCore, isCoach, isCr, isFaculty, isStaff, roleLabel } from '../model/access';
import { isUnderway } from '../model/words';
import { choose, Dialog, showMessage } from './dialogs';
import { Icon, type IconName } from './Icon';
import { changePassword, logOut } from './login';
import { Cards, Link, MedalLine, Nothing, Pager, useApp, useFestival, useViewer } from './parts';
import { go, useKept } from './router';
import { sportPicture } from './sportPicture';
import { syncLabel } from './syncText';
import { count, matchCard, roundCard } from './words';

// The four tabs: HomeFragment, DiscoverFragment, MatchesFragment and MoreFragment.

const BANNERS = [
  { tag: 'Flavium Arena', title: 'Every match, live', picture: 'football', colour: 'indigo',
    text: 'Follow scores as the organisers update them.' },
  { tag: 'POINTS TABLES', title: 'Who is on top?', picture: 'board', colour: 'teal',
    text: 'Standings change as soon as a result is finalised.' },
];

const initial = (name: string): string => name.trim().slice(0, 1).toUpperCase() || '?';

/** The lavender card: what somebody with this role does first. */
function Access() {
  const { festival, viewer } = useApp();
  let [text, action, to] = ['Are you an organiser? Log in to update scores and manage the festival.',
    'Organiser login', '/login'];
  if (isAdmin(viewer)) {
    const { registrations, results } = festival.waiting();
    [text, action, to] = [`${registrations} registrations waiting for approval and ${results} results `
      + 'waiting to be finalised.', 'Manage sports', '/sports'];
  } else if (isAsooCore(viewer)) {
    const mine = festival.matches().filter((m) => !m.isFinal && m.assignedTo === viewer!.id).length;
    [text, action, to] = [`You have ${mine} assigned matches that are not final yet.`,
      'Open my matches', '/matches/mine'];
  } else if (isCoach(viewer)) {
    [text, action, to] = [viewer!.sportNames
      ? `You are the Coach for ${viewer!.sportNames}. You manage their categories, registrations, `
        + 'fixtures and results.'
      : 'You are a Coach. Faculty has not assigned a sport to you yet.', 'Open sports', '/discover'];
  } else if (isCr(viewer)) {
    [text, action, to] = [`You are the Branch CR of ${viewer!.branchName}. Register your teams and follow `
      + 'their fixtures.', 'Manage my branch', `/branch/${viewer!.branchId}`];
  }
  return (
    <Link to={to} className="access">
      <span>{text}<strong>{action} <Icon name="forward" /></strong></span>
      <img src="/pictures/board.svg" alt="" width="76" height="76" />
    </Link>
  );
}

export function Home() {
  const festival = useFestival();
  const name = useViewer()?.name.trim();
  const hour = new Date().getHours();
  const medals = festival.medalTable().filter((row) => row.total > 0).slice(0, 3);
  const matches = festival.matches();
  const next = [...matches.filter(isUnderway), ...matches.filter((m) => m.status === 'UPCOMING')];
  const choosePointsTable = () => {
    const categories = festival.categories();
    if (categories.length === 0) {
      showMessage('No categories have been added yet.');
    } else {
      choose('Points table for', categories.map((c) => ({ id: c.id, label: `${c.sport.name}: ${c.name}` })),
        (id) => go(`/standings/${id}`));
    }
  };
  return (
    <>
      <div className="person">
        <span className="avatar small" aria-hidden="true">{name ? initial(name) : 'G'}</span>
        <h1 className="greeting">{`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}`
          + (name ? `, ${name.split(/\s+/)[0]}` : '')}</h1>
      </div>
      <div className="actions">
        <Link to="/discover"><Icon name="trophy" />Sports</Link>
        <Link to="/matches"><Icon name="live" />Live scores</Link>
        <Link to="/matches/results"><Icon name="result" />Results</Link>
        <button type="button" onClick={choosePointsTable}><Icon name="table" />Points tables</button>
      </div>
      <Pager label="News" className="banners">
        {BANNERS.map((b) => <Banner key={b.title} {...b} />)}
      </Pager>
      <More title="Medal table" to="/medals" label="Full medal table" />
      {medals.map((row) => <MedalLine key={row.branch.id} row={row} to="/medals" />)}
      {medals.length === 0 && <p className="body">No medals have been decided yet.</p>}
      <More title="Live and upcoming" to="/matches" label="All matches" />
      <Cards cards={next.slice(0, 3).map((m) => ({ id: m.id, ...matchCard(m) }))} />
      {next.length === 0 && <p className="body">No live or upcoming matches right now.</p>}
      <Access />
      <More title="Sports" to="/discover" label="All sports" />
      <SportTiles most={4} />
    </>
  );
}

/** A heading with an arrow to the whole list. */
function More({ title, to, label }: { title: string; to: string; label: string }) {
  return (
    <div className="heading">
      <h2>{title}</h2>
      <Link to={to} aria-label={label}><Icon name="forward" /></Link>
    </div>
  );
}

function Banner({ tag, title, text, picture, colour }: Omit<(typeof BANNERS)[number], 'id'>) {
  return (
    <div className={`banner-card ${colour}`}>
      <div><small>{tag}</small><strong>{title}</strong><span>{text}</span></div>
      <img src={`/pictures/${picture}.svg`} alt="" width="84" height="84" />
    </div>
  );
}

function SportTiles({ most }: { most?: number }) {
  const festival = useFestival();
  return (
    <ul className="tiles">
      {festival.sports().slice(0, most).map((sport) => (
        <li key={sport.id}>
          <Link to={`/sport/${sport.id}`}>
            <img src={sportPicture(sport.name)} alt="" width="68" height="68" />
            <strong>{sport.name}</strong>
            <span>{count(festival.categoriesOf(sport.id).length, 'category', 'categories')}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Discover() {
  return (
    <>
      <h1>Discover</h1>
      <Banner tag="ALL SPORTS" title="Pick a sport to follow" picture="trophy" colour="teal"
        text="See its categories, teams, fixtures and points table." />
      <SportTiles />
      {useFestival().sports().length === 0 && <p className="body centre">No sports have been added yet.</p>}
    </>
  );
}

export function Matches({ results: openResults, mine: openMine }: { results: boolean; mine: boolean }) {
  const festival = useFestival();
  const viewer = useViewer();
  const asoo = isAsooCore(viewer);
  const [onlyMine, setOnlyMine] = useKept('mine', openMine);
  const mine = asoo && onlyMine;
  const [results, setResults] = useKept('results', openResults);
  const [sport, setSport] = useKept<string | null>('sport', null);
  const [filtering, setFiltering] = useState(false);
  const cards = [
    ...festival.matches().filter((m) => m.isFinal === results && (!mine || m.assignedTo === viewer!.id)
      && (sport === null || m.category.sport.name === sport)).map((m) => ({ id: m.id, ...matchCard(m) })),
    ...festival.rounds().filter((r) => r.isFinal === results && (!mine || r.assignedTo === viewer!.id)
      && (sport === null || r.category.sport.name === sport)).map((r) => ({ id: r.id, ...roundCard(r, true) })),
  ];
  const chip = (group: string, name: string, on: boolean, choose: () => void) => (
    <label key={name}>
      <input type="radio" name={group} checked={on} onChange={choose} />
      <Icon name="check" />{name}
    </label>
  );
  const note = [sport !== null && `Sport: ${sport}`, mine && 'Assigned to me'].filter(Boolean).join('  |  ');
  return (
    <>
      <div className="title">
        <h1>Matches</h1>
        <button type="button" aria-label="Filter" onClick={() => setFiltering(true)}><Icon name="filter" /></button>
      </div>
      <div className="switch" role="group" aria-label="Which matches">
        <button type="button" aria-pressed={!results} onClick={() => setResults(false)}>Upcoming</button>
        <button type="button" aria-pressed={results} onClick={() => setResults(true)}>Results</button>
      </div>
      {note && <p className="body filtered">{note}</p>}
      <Cards cards={cards} />
      {cards.length === 0 && (
        <Nothing title={results ? 'No results yet' : 'No upcoming matches'}
          text={results ? 'Results appear here once a Core has finalised them.'
            : 'Fixtures appear here as soon as they are scheduled.'}>
          <Link to="/discover" className="button">Browse sports</Link>
        </Nothing>
      )}
      {filtering && (
        <Dialog className="sheet" label="Filters" onClose={() => setFiltering(false)}>
          <i className="handle" />
          <div className="title">
            <h2>Filters</h2>
            <button type="button" className="done" onClick={() => setFiltering(false)}>Done</button>
          </div>
          <h3>Sport</h3>
          <div className="chips" role="radiogroup" aria-label="Sport">
            {chip('sport', 'All sports', sport === null, () => setSport(null))}
            {festival.sports().map((s) => chip('sport', s.name, sport === s.name, () => setSport(s.name)))}
          </div>
          {asoo && (
            <>
              <h3>Show</h3>
              <div className="chips" role="radiogroup" aria-label="Show">
                {chip('scope', 'All matches', !onlyMine, () => setOnlyMine(false))}
                {chip('scope', 'Assigned to me', onlyMine, () => setOnlyMine(true))}
              </div>
            </>
          )}
          <button type="button" className="button"
            onClick={() => { setSport(null); setOnlyMine(false); setFiltering(false); }}>Reset</button>
        </Dialog>
      )}
    </>
  );
}

type Row = [icon: IconName, label: string, to: string | (() => void)];

const FESTIVAL_ROWS: Row[] = [
  ['trophy', 'Medal table', '/medals'],
  ['users', 'Branches', '/branches'],
  ['live', 'Sync status', '/sync'],
  ['download', 'Reports and downloads', '/reports'],
  ['search', 'Search all fixtures', '/fixtures'],
  ['trophy', 'Browse sports', '/discover'],
];
const importsComeLater = () =>
  showMessage('Importing is not in the web app yet. The Android app has it.');

export function MoreTab({ cloud }: { cloud: Cloud }) {
  const status = useSyncExternalStore(cloud.subscribe, cloud.status);
  const app = useApp();
  const { viewer } = app;
  const rows = (title: string, list: (Row | false)[]) => (
    <>
      <h2>{title}</h2>
      {list.map((row) => {
        if (!row) {
          return null;
        }
        const [icon, label, to] = row;
        const inside = (
          <>
            <Icon name={icon} /><span>{label}</span>
            {to === '/sync' && <em>{syncLabel(status)}</em>}<Icon name="chevron" />
          </>
        );
        return typeof to === 'string' ? <Link key={label} to={to} className="row">{inside}</Link>
          : (
            <button key={label} type="button" className={icon === 'logout' ? 'row red' : 'row'} onClick={to}>
              {inside}
            </button>
          );
      })}
    </>
  );
  return (
    <div className="more">
      <h1>Profile Settings</h1>
      <div className="person">
        <span className="avatar" aria-hidden="true">{viewer ? initial(viewer.name) : 'G'}</span>
        <div>
          <strong>{viewer?.name ?? 'Guest'}</strong>
          <small>{viewer ? `${roleLabel(viewer.role)}${isCr(viewer) ? `, ${viewer.branchName}` : ''}  |  ${viewer.email}`
            : 'Public visitor (no account needed)'}</small>
        </div>
      </div>
      {isStaff(viewer) && rows('Organiser tools', [
        isAdmin(viewer) && ['trophy', 'Manage sports', '/sports'],
        isAdmin(viewer) && ['upload', 'Import registrations (Excel)', importsComeLater],
        isAdmin(viewer) && ['upload', 'Import fixtures (Excel)', importsComeLater],
        isAdmin(viewer) && ['users', 'Accounts and roles', '/accounts'],
        isFaculty(viewer) && ['shield', 'Administrative settings', '/settings'],
        isAsooCore(viewer) && ['matches', 'My assigned matches', '/matches/mine'],
      ])}
      {isCoach(viewer) && rows('My sports',
        [['trophy', viewer!.sportNames || 'No sports assigned yet', '/discover']])}
      {isCr(viewer) && rows('My branch',
        [['users', `Manage ${viewer!.branchName}`, `/branch/${viewer!.branchId}`]])}
      {rows('Festival', FESTIVAL_ROWS)}
      {rows('Settings', [
        ['slides', 'Onboarding', '/welcome'],
        ['info', 'About', '/about'],
        viewer !== null && ['edit', 'Change my password', () => changePassword(app)],
        viewer === null ? ['login', 'Organiser login', '/login']
          : ['logout', 'Log out', () => void logOut(app)],
      ])}
      <p className="version">Version {__APP_VERSION__} (web)</p>
    </div>
  );
}
