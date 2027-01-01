// Puts the pictures of both apps next to each other: pictures/side-by-side/*.png
// Needs pictures/android (scripts/read-android.mjs pictures, e2e/android-record.spec.ts) and
// pictures/web (e2e/android.spec.ts, e2e/organisers-android.spec.ts).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { webkit } from '@playwright/test';

const SHEETS = {
  '1-tabs': ['home', 'discover', 'matches', 'more'],
  '2-tabs': ['results', 'points-tables', 'sport-football', 'foot'],
  '3-medals': ['medals', 'branches', 'branch-it', 'about'],
  '4-tables': ['foot-table', 'cricket-table', 'badminton-rounds', 'run-placings'],
  '5-matches': ['foot-live', 'cricket-runs', 'tennis-match', 'badminton-match'],
  '6-events': ['run-heats', 'run-heat-1', 'shot-put-final', 'relay-final'],
  '7-lists': ['foot-teams', 'foot-team', 'foot-fixtures', 'fixtures'],
  '8-other': ['sync', 'reports', 'empty-teams', 'chess-tie-break'],
  'organisers-1-login': ['visitor-login', 'visitor-login-form', 'faculty-password', 'faculty-logout'],
  'organisers-2-more': ['faculty-more', 'asoo-more', 'coach-more', 'cr-more'],
  'organisers-3-accounts': ['faculty-accounts', 'faculty-account', 'faculty-account-add', 'faculty-settings'],
  'organisers-4-sports': ['faculty-sports', 'faculty-sport-add', 'faculty-branches', 'faculty-branch-add'],
  'organisers-5-categories': ['faculty-category', 'faculty-category-edit', 'faculty-category-add', 'coach-sport'],
  'organisers-6-registrations': ['faculty-teams', 'faculty-registration', 'cr-registration', 'cr-register'],
  'organisers-7-fixtures': ['faculty-fixtures', 'faculty-fixture-add', 'faculty-match', 'faculty-fixture-edit'],
  'organisers-8-roles': ['coach-home', 'cr-branch', 'asoo-mine', 'asoo-team'],
};
const picture = (file) => (existsSync(file)
  ? `<img src="data:image/png;base64,${readFileSync(file).toString('base64')}">` : '<i>no picture</i>');

const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 2400, height: 800 } });
mkdirSync('pictures/side-by-side', { recursive: true });
for (const [name, screens] of Object.entries(SHEETS)) {
  await page.setContent(`<style>body{margin:16px;background:#ddd;font:600 18px sans-serif;display:flex;gap:28px}
    div{display:grid;grid-template-columns:280px 280px;gap:6px}h2{grid-column:span 2;margin:0;font-size:20px}
    img{width:280px;border:1px solid #888}img:last-child{margin-top:31px}</style>${screens.map((screen) => `<div><h2>${screen}</h2>
    <span>Android</span><span>Web app</span>${picture(`pictures/android/${screen}.png`)}
    ${picture(`pictures/web/${screen}.png`)}</div>`).join('')}`);
  await page.screenshot({ path: `pictures/side-by-side/${name}.png`, fullPage: true });
}
await browser.close();
