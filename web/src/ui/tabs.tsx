import { useState, useSyncExternalStore } from 'react';
import type { Cloud } from '../cloud/cloud';
import { isUnderway } from '../model/words';
import { choose, Dialog, showMessage } from './dialogs';
import { Icon, type IconName } from './Icon';
import { Cards, Link, MedalLine, Nothing, Pager, useFestival } from './parts';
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

export function Home() {
  const festival = useFestival();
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
        <span className="avatar small" aria-hidden="true">G</span>
        <h1 className="greeting">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</h1>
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
      <Link to="/login" className="access">
        <span>
          Are you an organiser? Log in to update scores and manage the festival.
          <strong>Organiser login <Icon name="forward" /></strong>
        </span>
        <img src="/pictures/board.svg" alt="" width="76" height="76" />
      </Link>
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

export function Matches({ results: openResults }: { results: boolean }) {
  const festival = useFestival();
  const [results, setResults] = useKept('results', openResults);
  const [sport, setSport] = useKept<string | null>('sport', null);
  const [filtering, setFiltering] = useState(false);
  const cards = [
    ...festival.matches().filter((m) => m.isFinal === results
      && (sport === null || m.category.sport.name === sport)).map((m) => ({ id: m.id, ...matchCard(m) })),
    ...festival.rounds().filter((r) => r.isFinal === results
      && (sport === null || r.category.sport.name === sport)).map((r) => ({ id: r.id, ...roundCard(r, true) })),
  ];
  const chip = (name: string, value: string | null) => (
    <label key={name}>
      <input type="radio" name="sport" checked={sport === value} onChange={() => setSport(value)} />
      <Icon name="check" />{name}
    </label>
  );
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
      {sport !== null && <p className="body filtered">Sport: {sport}</p>}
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
            {chip('All sports', null)}
            {festival.sports().map((s) => chip(s.name, s.name))}
          </div>
          <button type="button" className="button"
            onClick={() => { setSport(null); setFiltering(false); }}>Reset</button>
        </Dialog>
      )}
    </>
  );
}

const FESTIVAL_ROWS: [IconName, string, string][] = [
  ['trophy', 'Medal table', '/medals'],
  ['users', 'Branches', '/branches'],
  ['live', 'Sync status', '/sync'],
  ['download', 'Reports and downloads', '/reports'],
  ['search', 'Search all fixtures', '/fixtures'],
  ['trophy', 'Browse sports', '/discover'],
];
const SETTINGS_ROWS: [IconName, string, string][] = [
  ['slides', 'Onboarding', '/welcome'],
  ['info', 'About', '/about'],
  ['login', 'Organiser login', '/login'],
];

export function MoreTab({ cloud }: { cloud: Cloud }) {
  const status = useSyncExternalStore(cloud.subscribe, cloud.status);
  const rows = (title: string, list: typeof FESTIVAL_ROWS) => (
    <>
      <h2>{title}</h2>
      {list.map(([icon, label, to]) => (
        <Link key={to} to={to} className="row">
          <Icon name={icon} /><span>{label}</span>
          {to === '/sync' && <em>{syncLabel(status)}</em>}<Icon name="chevron" />
        </Link>
      ))}
    </>
  );
  return (
    <div className="more">
      <h1>Profile Settings</h1>
      <div className="person">
        <span className="avatar" aria-hidden="true">G</span>
        <div><strong>Guest</strong><small>Public visitor (no account needed)</small></div>
      </div>
      {rows('Festival', FESTIVAL_ROWS)}
      {rows('Settings', SETTINGS_ROWS)}
      <p className="version">Version {__APP_VERSION__} (web)</p>
    </div>
  );
}
