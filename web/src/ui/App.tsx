import { useSyncExternalStore, type ReactNode } from 'react';
import type { Running } from '../start';
import { Icon, type IconName } from './Icon';
import { back, go, usePath } from './router';
import { sportPicture } from './sportPicture';
import { bannerText, syncDetails, syncLabel } from './syncText';

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/discover', label: 'Discover', icon: 'discover' },
  { path: '/matches', label: 'Matches', icon: 'matches' },
  { path: '/more', label: 'More', icon: 'more' },
];

export function App({ db, cloud, update }: Running & { update: (() => void) | null }) {
  const path = usePath();
  useSyncExternalStore(db.subscribe, db.version);
  const status = useSyncExternalStore(cloud.subscribe, cloud.status);
  const problem = db.problem();
  if (problem) {
    return <Message title="Nothing more can be stored" text={problem} button="Open again"
      action={() => location.reload()} />;
  }
  if (path === '/sync') {
    return <SyncStatus cloud={cloud} />;
  }
  const tab = TABS.find((t) => t.path === path) ?? TABS[0]!;
  const banner = bannerText(status);
  return (
    <>
      {update && (
        <button type="button" className="update" onClick={update}>New version, tap to reload</button>
      )}
      {banner && <p className="banner" role="status">{banner}</p>}
      <main key={tab.path}>
        {tab.path === '/' && <Home />}
        {tab.path === '/discover' && <Discover db={db} />}
        {tab.path === '/matches' && <NextStage title="Matches" />}
        {tab.path === '/more' && <More cloud={cloud} />}
      </main>
      <nav aria-label="Main">
        {TABS.map((t) => (
          <a key={t.path} href={t.path} aria-current={t === tab ? 'page' : undefined}
            onClick={(event) => { event.preventDefault(); go(t.path); }}>
            <Icon name={t.icon} />{t.label}
          </a>
        ))}
      </nav>
    </>
  );
}

function Home() {
  const hour = new Date().getHours();
  const time = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  return (
    <>
      <div className="person">
        <span className="avatar small" aria-hidden="true">G</span>
        <h1 className="greeting">Good {time}</h1>
      </div>
      <p className="empty">Medals and matches are added in the next stage.</p>
    </>
  );
}

function NextStage({ title }: { title: string }) {
  return <><h1>{title}</h1><p className="empty">This screen is added in the next stage.</p></>;
}

function Discover({ db }: Pick<Running, 'db'>) {
  const sports = db.all('sports').sort((a, b) =>
    String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' }));
  const categories = db.all('categories');
  return (
    <>
      <h1>Discover</h1>
      <section className="banner-card">
        <small>ALL SPORTS</small>
        <strong>Pick a sport to follow</strong>
        <span>See its categories, teams, fixtures and points table.</span>
      </section>
      {sports.length === 0 && <p className="empty">No sports have been added yet.</p>}
      <ul className="tiles">
        {sports.map((sport) => {
          const count = categories.filter((c) => c.sport_id === sport.id).length;
          return (
            <li key={String(sport.id)}>
              <img src={sportPicture(String(sport.name))} alt="" width="68" height="68" />
              <strong>{sport.name}</strong>
              <span>{count} {count === 1 ? 'category' : 'categories'}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function More({ cloud }: Pick<Running, 'cloud'>) {
  const status = useSyncExternalStore(cloud.subscribe, cloud.status);
  return (
    <>
      <h1>Profile Settings</h1>
      <div className="person">
        <span className="avatar" aria-hidden="true">G</span>
        <div><strong>Guest</strong><small>Public visitor (no account needed)</small></div>
      </div>
      <button type="button" className="row" onClick={() => go('/sync')}>
        <Icon name="live" /><span>Sync status</span><em>{syncLabel(status)}</em><Icon name="chevron" />
      </button>
      <p className="version">Version {__APP_VERSION__} (web)</p>
    </>
  );
}

function SyncStatus({ cloud }: Pick<Running, 'cloud'>) {
  const { title, lines, note } = syncDetails(useSyncExternalStore(cloud.subscribe, cloud.status));
  return (
    <Screen title="Sync status" parent="/more">
      <section className="soft-card">
        <h2>{title}</h2>
        {lines.map((line) => <p key={line}>{line}</p>)}
      </section>
      <p className="note">{note}</p>
    </Screen>
  );
}

/** An inner screen, with the back arrow that an iPhone does not have itself. */
function Screen({ title, parent, children }: { title: string; parent: string; children: ReactNode }) {
  return (
    <>
      <header>
        <button type="button" aria-label="Back" onClick={() => back(parent)}><Icon name="back" /></button>
        <h1>{title}</h1>
      </header>
      <main className="inner">{children}</main>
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
      <button type="button" className="primary" onClick={action}>{button}</button>
    </main>
  );
}
