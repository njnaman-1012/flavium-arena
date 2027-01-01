import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { Cloud } from '../cloud/cloud';
import { festivalOf } from '../model/festival';
import type { Running } from '../start';
import { Accounts, Settings } from './accounts';
import { Dialogs, showMessage } from './dialogs';
import { Icon, type IconName } from './Icon';
import { BranchForm, CategoryForm, FixtureForm, RegistrationForm } from './edit';
import { About, Reports, SyncStatus, Welcome, welcomeSeen } from './info';
import { Login } from './login';
import { AppContext, Link, Main, type AppState } from './parts';
import { Fixtures, MatchPage, RoundPage, Rounds } from './play';
import { Branches, BranchPage, MedalTable, Standings } from './results';
import { useStep } from './router';
import { AddSport, CategoryPage, SportPage, Sports, Teams } from './sports';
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
  const [name, id, part, more] = path.split('/').slice(1);
  if (id) {
    switch (name) {
      case 'sports': return <AddSport />;
      case 'sport': return part === 'add' ? <CategoryForm sport={id} /> : <SportPage id={id} />;
      case 'category':
        switch (part) {
          case 'edit': return <CategoryForm id={id} />;
          case 'teams': return <Teams id={id} />;
          case 'register': return <RegistrationForm category={id} branch={more} />;
          case 'fixtures': return more === 'add' ? <FixtureForm category={id} /> : <Fixtures category={id} />;
          case 'rounds': return <Rounds id={id} />;
        }
        return <CategoryPage id={id} />;
      case 'registration': return <RegistrationForm id={id} />;
      case 'match': return part === 'edit' ? <FixtureForm id={id} /> : <MatchPage id={id} />;
      case 'round': return <RoundPage id={id} />;
      case 'standings': return <Standings id={id} />;
      case 'branches': return <BranchForm id={null} />;
      case 'branch': return part === 'edit' ? <BranchForm id={id} /> : <BranchPage id={id} />;
    }
  }
  switch (name) {
    case 'medals': return <MedalTable />;
    case 'branches': return <Branches />;
    case 'sports': return <Sports />;
    case 'accounts': return <Accounts />;
    case 'settings': return <Settings />;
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
  const version = useSyncExternalStore(db.subscribe, db.version);
  const { notices } = useSyncExternalStore(cloud.subscribe, cloud.status);
  useEffect(() => {
    const texts = notices > 0 ? cloud.takeNotices() : [];
    if (texts.length > 0) {
      showMessage(texts.join('\n\n'), true);
    }
  }, [cloud, notices]);
  const state = useMemo<AppState>(() => ({
    db, cloud, festival: festivalOf(db), viewer: cloud.session.viewer(), by: cloud.session.id(),
  }), [db, cloud, version]);
  const problem = db.problem();
  if (problem) {
    return <Message title="Nothing more can be stored" text={problem} button="Open again"
      action={() => location.reload()} />;
  }
  // The first time, the welcome pages come before the Home tab. A link to something opens that.
  const screen = path === '/welcome' || (path === '/' && !welcomeSeen()) ? <Welcome />
    : innerScreen(path, cloud) ?? <Tabs path={path} cloud={cloud} update={update} />;
  return (
    <AppContext value={state}>
      <div key={id} className="screen">{screen}</div>
      <Dialogs step={id} />
    </AppContext>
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
        {tab.path === '/matches' && (
          <Matches results={path === '/matches/results'} mine={path === '/matches/mine'} />
        )}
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
