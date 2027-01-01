# Flavium Arena for iPhone (web app)

The same festival as the Android app, in the browser of an iPhone. The plan, the security
measures and the stages are in [docs/WEB_APP_PLAN.md](../docs/WEB_APP_PLAN.md).

**Stages 1 to 3 are built:** the local database, the sync engine, the install files, the security
settings, every screen a visitor sees, logging in, and the management of accounts, branches,
sports, categories, registrations and fixtures. Scoring, team logos, imports and downloads are not
there yet, and the app says so. It is not online, and it can reach only the Firebase emulators on
this computer.

## Try it

Needs Node 22 or later, the Firebase CLI and Java (the one inside Android Studio is enough).
Run in this folder, once:

    npm ci
    npx playwright install webkit

Start the emulators in the main folder of the repository, and leave them running:

    firebase emulators:start --only firestore,auth --project demo-flavium

Then, in this folder:

| Command | What it does |
|---|---|
| `npm run check` | Builds, runs the quick tests, checks the packages for known problems |
| `npm run test:server` | Tests against the real `firestore.rules`. **Empties the emulators first** |
| `npm run test:phone` | Tests in WebKit, the engine of Safari. Also uses the emulators |
| `npm run serve` | Shows the built app at http://127.0.0.1:5000 |

Run `test:server` and `test:phone` one after the other: they use the same emulators.

## Where things are

| Folder | Content |
|---|---|
| `src/data` | The tables and their rules, the local database, storing it on the phone |
| `src/model` | Branches, sports, teams, fixtures and events, and their short texts |
| `src/manage` | What organisers may change, and the checks before it is saved |
| `src/scoring` | Points tables, medals, sets, results in words |
| `src/sync` | The sync engine, and what the public and visitors may see |
| `src/cloud` | Firestore, logging in and out, the session record, staying up to date |
| `src/ui` | Screens, icons, colours |
| `firebase.json` | Hosting settings with the security headers. Nothing has been deployed |

Three rules for everybody who changes this:

- A form says "saved" only after `await db.saved()`. Before that the change is only in memory.
- Every change a person makes goes through `LocalDb`, which writes a note first (`src/data/journal.ts`).
  The note is what survives when the app is closed in the same moment.
- Never turn text into HTML. A test looks for it.

What happens at the end of a session is in `src/cloud/session.ts`:

- Only public data stays on the phone. Changes that had not reached the server are locked with a
  key made from the password (`locker.ts`). The next login of the same account sends them.
- A password is never stored. After a password reset the app asks for the earlier one, once.
- When the server refuses a change, the app first asks whether this phone still has the account.
  If not, the change is locked and not given up.

After changing a drawing of the Android app, run `node scripts/convert-pictures.mjs`.

## The same as Android

`tests/scoring.test.ts` holds the Android unit tests with the same numbers. `e2e/android.spec.ts`
compares the text of every visitor screen with `e2e/android-screens.json`, which was written down
from the real Android app with the same invented festival (`tests/demoFestival.ts`).

`e2e/organisers-android.spec.ts` does the same for the screens of each role, with
`e2e/android-organiser-screens.json`. What is different on purpose is listed in both tests.

After changing a visitor screen of the Android app, write it down again:

1. In `app/src/debug/res/values/config.xml` set `firebase_emulator_host` to `127.0.0.1` and
   `seed_dev_data` to `false`, build and install the debug app on an **Android emulator**, and
   undo the two changes. Never use a phone with real data: the script empties the app.
2. Delete `e2e/android-screens.json`, then `node scripts/read-android.mjs text`
3. For the organisers: remove the screen from `e2e/android-organiser-screens.json`, then
   `EMULATED_PROJECT=flavium-arena npx playwright test e2e/android-record.spec.ts`
4. For pictures: `node scripts/read-android.mjs pictures`, then `npx playwright test
   e2e/android.spec.ts`, then `node scripts/side-by-side.mjs`. They are in `pictures/`, which is
   not in git.

The same debug build is used by `e2e/android-sync.spec.ts`, which changes things on the real Android
app and in the web app in turn, with and without internet. It is skipped unless `EMULATED_PROJECT` is
`flavium-arena`.
