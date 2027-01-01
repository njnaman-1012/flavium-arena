import { useSyncExternalStore, type ReactNode } from 'react';
import type { Cloud } from '../cloud/cloud';
import { festivalOf } from '../model/festival';
import type { Running } from '../start';
import { Dialogs } from './dialogs';
import { Icon, type IconName } from './Icon';
import { About, Login, Reports, SyncStatus, Welcome, welcomeSeen } from './info';
import { FestivalContext, Link, Main } from './parts';
import { Fixtures, MatchPage, RoundPage, Rounds } from './play';
import { Branches, BranchPage, MedalTable, Standings } from './results';
import { useStep } from './router';
import { CategoryPage, SportPage, Teams } from './sports';
import { bannerText } from './syncText';
import { Discover, Home, Matches, MoreTab } from './tabs';

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/discover', label: 'Discover', icon: 'discover' },
  { path: '/matches', label: 'Matches', icon: 'matches' },
  { path: '/more', label: 'More', icon: 'more' },
];

/** The inner screen of an address, or null for the tabs. */
function innerScreen(path: string, cloud: Cloud): ReactNode {
  const [name, id, part] = path.split('/').slice(1);
  if (id) {
    switch (name) {
      case 'sport': return <SportPage id={id} />;
      case 'category':
        return part === 'teams' ? <Teams id={id} /> : part === 'fixtures' ? <Fixtures category={id} />
          : part === 'rounds' ? <Rounds id={id} /> : <CategoryPage id={id} />;
      case 'match': return <MatchPage id={id} />;
      case 'round': return <RoundPage id={id} />;
      case 'standings': return <Standings id={id} />;
      case 'branch': return <BranchPage id={id} />;
    }
  }
  switch (name) {
    case 'medals': return <MedalTable />;
    case 'branches': return <Branches />;
    case 'fixtures': return <Fixtures />;
    case 'reports': return <Reports />;
    case 'about': return <About />;
    case 'sync': return <SyncStatus cloud={cloud} />;
    case 'login': return <Login />;
  }
  return null;
}

export function App({ db, cloud, update }: Running & { update: (() => void) | null }) {
  const { path, id } = useStep();
  useSyncExternalStore(db.subscribe, db.version);
  const problem = db.problem();
  if (problem) {
    return <Message title="Nothing more can be stored" text={problem} button="Open again"
      action={() => location.reload()} />;
  }
  // The first time, the welcome pages come before the Home tab. A link to something opens that.
  const screen = path === '/welcome' || (path === '/' && !welcomeSeen()) ? <Welcome />
    : innerScreen(path, cloud) ?? <Tabs path={path} cloud={cloud} update={update} />;
  return (
    <FestivalContext value={festivalOf(db)}>
      <div key={id} className="screen">{screen}</div>
      <Dialogs step={id} />
    </FestivalContext>
  );
}

function Tabs({ path, cloud, update }: {
  path: string; cloud: Cloud; update: (() => void) | null;
}) {
  const tab = TABS.find((t) => t.path === `/${path.split('/')[1]}`) ?? TABS[0]!;
  const banner = bannerText(useSyncExternalStore(cloud.subscribe, cloud.status));
  return (
    <>
      {update && (
        <button type="button" className="update" onClick={update}>New version, tap to reload</button>
      )}
      {banner && <p className="banner" role="status">{banner}</p>}
      <Main>
        {tab.path === '/' && <Home />}
        {tab.path === '/discover' && <Discover />}
        {tab.path === '/matches' && <Matches results={path === '/matches/results'} />}
        {tab.path === '/more' && <MoreTab cloud={cloud} />}
      </Main>
      <nav aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.path} to={t.path} aria-current={t === tab ? 'page' : undefined}>
            <Icon name={t.icon} />{t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** A whole page with one message and one thing to do. */
export function Message({ title, text, button, action }: {
  title: string; text: string; button: string; action: () => void;
}) {
  return (
    <main className="message">
      <img src="/icons/icon-192.png" alt="" width="96" height="96" />
      <h1>{title}</h1>
      <p>{text}</p>
      <button type="button" className="button" onClick={action}>{button}</button>
    </main>
  );
}
