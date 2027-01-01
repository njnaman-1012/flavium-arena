import type { Person } from './server';

/**
 * The screens of the organisers with the festival of tests/festival.ts: who looks, the address
 * in the web app, and what to tap in the Android app, starting at the Home tab.
 */
export interface OrganiserScreen {
  name: string;
  who: Person | 'visitor';
  path: string;
  taps: string[];
  /** Taps in the web app after opening the address. */
  then: string[];
}

const at = (name: string, path: string, taps: string[], then: string[] = []): OrganiserScreen =>
  ({ name, who: name.split('-')[0] as Person, path, taps, then });
const sevens = ['Discover', 'Football', "Men's 7-a-side"];
const teams = [...sevens, 'Teams and participants'];
const fixtures = [...sevens, 'Fixtures and scores'];
const match = ['IT Lions vs CS Tigers'];
const accounts = ['More', 'Accounts and roles'];

export const ORGANISER_SCREENS: OrganiserScreen[] = [
  at('visitor-login', '/login', ['More', 'Organiser login']),
  at('visitor-login-form', '/login', ['More', 'Organiser login', 'Faculty Login'], ['Faculty Login']),

  at('faculty-home', '/', []),
  at('faculty-more', '/more', ['More']),
  at('faculty-logout', '/more', ['More', 'Log out'], ['Log out']),
  at('faculty-password', '/more', ['More', 'Change my password'], ['Change my password']),
  at('faculty-sports', '/sports', ['More', 'Manage sports']),
  at('faculty-sport-add', '/sports/add', ['More', 'Manage sports', 'Add sport']),
  at('faculty-branches', '/branches', ['More', 'Branches']),
  at('faculty-branch-add', '/branches/add', ['More', 'Branches', 'Add branch']),
  at('faculty-accounts', '/accounts', accounts),
  at('faculty-account', '/accounts', [...accounts, 'CR of IT'], ['CR of IT']),
  at('faculty-account-add', '/accounts', [...accounts, 'Add account'], ['Add account']),
  at('faculty-settings', '/settings', ['More', 'Administrative settings']),
  at('faculty-category', '/category/sevens', sevens),
  at('faculty-category-edit', '/category/sevens/edit', [...sevens, 'Edit category settings']),
  at('faculty-category-add', '/sport/football/add', ['Discover', 'Football', 'Add category']),
  at('faculty-teams', '/category/sevens/teams', teams),
  at('faculty-registration', '/registration/waiting', [...teams, 'IT Waiting']),
  at('faculty-register', '/category/sevens/register', [...teams, 'Register a team']),
  at('faculty-fixtures', '/category/sevens/fixtures', fixtures),
  at('faculty-fixture-add', '/category/sevens/fixtures/add', [...fixtures, 'Add fixture']),
  at('faculty-match', '/match/live', match),
  at('faculty-fixture-edit', '/match/live/edit', [...match, 'Edit fixture details']),

  at('core-more', '/more', ['More']),
  at('core-accounts', '/accounts', accounts),

  at('asoo-home', '/', []),
  at('asoo-more', '/more', ['More']),
  at('asoo-mine', '/matches/mine', ['More', 'My assigned matches']),
  at('asoo-team', '/category/sevens/teams', [...teams, 'CS Tigers'], ['CS Tigers']),

  at('coach-home', '/', []),
  at('coach-more', '/more', ['More']),
  at('coach-sport', '/sport/football', ['Discover', 'Football']),
  at('coach-other-sport', '/sport/badminton', ['Discover', 'Badminton']),

  at('cr-home', '/', []),
  at('cr-more', '/more', ['More']),
  at('cr-branch', '/branch/it', ['More', 'Branches', 'Information Technology']),
  at('cr-registration', '/registration/team-it', [...teams, 'IT Lions']),
  at('cr-register', '/category/sevens/register', [...teams, 'Register a team']),
];
