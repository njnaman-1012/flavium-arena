import { useSyncExternalStore } from 'react';
import type { Cloud } from '../cloud/cloud';
import { Icon, type IconName } from './Icon';
import { Cards, downloadsComeLater, Nothing, Pager, Screen } from './parts';
import { go } from './router';
import { syncDetails } from './syncText';

// The pages about the app itself: OnboardingActivity, AboutActivity, CloudActivity and
// ReportsActivity.

const PAGES = [
  { picture: '/pictures/onboard_1.svg', title: 'Every Sport in One Place',
    text: 'Browse all Flavium sports and categories, see who has registered and find when and where '
      + 'each match is played.' },
  { picture: '/pictures/onboard_2.svg', title: 'Live Scores as They Happen',
    text: 'Organisers update scores from the ground, so you can follow every match without leaving '
      + 'your seat.' },
  { picture: '/pictures/onboard_3.svg', title: 'Points Tables and Results',
    text: 'Standings are worked out from finalised results, so the table you see is always the '
      + 'official one.' },
];
/** Only in the browser: once the app is on the Home Screen there is nothing left to add. */
const INSTALL = {
  picture: '/icons/icon-192.png', title: 'Put It on Your Home Screen',
  text: 'In Safari, tap Share, then Add to Home Screen. If you do not see Share, tap the three '
    + 'dots first. The app then opens like any other, also without internet.',
};

const SEEN = 'welcome-seen';
export const welcomeSeen = (): boolean => localStorage.getItem(SEEN) !== null;

export function Welcome() {
  const installed = matchMedia('(display-mode: standalone)').matches;
  const leave = () => {
    localStorage.setItem(SEEN, '1');
    go('/', true);
  };
  return (
    <main className="welcome">
      <img src="/icons/icon-192.png" alt="Flavium Arena logo" width="88" height="88" />
      <Pager label="About the app" className="pages">
        {(installed ? PAGES : [...PAGES, INSTALL]).map((page) => (
          <div key={page.title}>
            <img src={page.picture} alt="" width="264" height="220" />
            <h1>{page.title}</h1>
            <p>{page.text}</p>
          </div>
        ))}
      </Pager>
      <button type="button" className="button" onClick={leave}>Explore the festival</button>
      <button type="button" className="button soft" onClick={() => { leave(); go('/login'); }}>
        Organiser login
      </button>
    </main>
  );
}

export function About() {
  return (
    <Screen title="About" parent="/more">
      <div className="logo">
        <img src="/icons/icon-192.png" alt="Flavium Arena logo" width="96" height="96" />
        <h2>Flavium Arena</h2>
        <span className="badge">Version {__APP_VERSION__} (web)</span>
        <p className="body">The official app for following and running the Flavium sports festival:
          fixtures, live scores, standings and medals.</p>
      </div>
      <h2 className="developer">Developer</h2>
      <div className="soft-card who">
        <span className="avatar" aria-hidden="true">NJ</span>
        <div><strong>Naman Jain</strong><small>Designer and developer</small></div>
      </div>
      <Contact icon="mail" label="Email" text="naman.jain1012@gmail.com"
        to="mailto:naman.jain1012@gmail.com?subject=Flavium%20Arena" />
      <Contact icon="link" label="LinkedIn" text="linkedin.com/in/jain-naman10"
        to="https://www.linkedin.com/in/jain-naman10" />
    </Screen>
  );
}

function Contact({ icon, label, text, to }: {
  icon: IconName; label: string; text: string; to: string;
}) {
  return (
    <a className="row contact" href={to} target="_blank" rel="noopener noreferrer">
      <Icon name={icon} /><span><small>{label}</small>{text}</span><Icon name="chevron" />
    </a>
  );
}

export function SyncStatus({ cloud }: { cloud: Cloud }) {
  const { title, lines, note } = syncDetails(useSyncExternalStore(cloud.subscribe, cloud.status));
  return (
    <Screen title="Sync status" parent="/more">
      <section className="soft-card">
        <h2>{title}</h2>
        {lines.length > 0 && <p>{lines.join('\n')}</p>}
      </section>
      <p className="body">{note}</p>
    </Screen>
  );
}

const REPORTS = [
  ['Festival report', 'Medal table, medals won and final results, ready to print', 'PDF'],
  ['Medal table', 'Gold, silver, bronze and total for every branch', 'CSV'],
  ['Branch list', 'Branches with their registrations and medal counts', 'CSV'],
  ['All registrations', 'Every team and participant, by branch, sport and category', 'CSV'],
  ['All fixtures and scores', 'The schedule of the festival with scores and winners', 'CSV'],
] as const;

export function Reports() {
  return (
    <Screen title="Reports and downloads" parent="/more">
      <p className="body intro">Tap a report and choose where to save it. CSV files open in Excel or Google
        Sheets.</p>
      <Cards cards={REPORTS.map(([title, text, badge], i) => ({
        id: title, title, text, badge, picture: `/pictures/${i === 0 ? 'board' : 'medal'}.svg`,
        onClick: downloadsComeLater,
      }))} />
    </Screen>
  );
}

export function Login() {
  return (
    <Screen title="Organiser login" parent="/">
      <Nothing title="Not in the web app yet"
        text="Organisers log in with the Android app. Everything else here works without an account." />
    </Screen>
  );
}
