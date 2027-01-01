# Flavium Arena for iPhone (web app)

The same festival as the Android app, in the browser of an iPhone. The plan, the security
measures and the stages are in [docs/WEB_APP_PLAN.md](../docs/WEB_APP_PLAN.md).

**Stages 1 and 2 are built:** the local database, the sync engine, the install files, the security
settings, and every screen a visitor sees. Logging in, editing, scoring and downloads are not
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
| `src/scoring` | Points tables, medals, sets, results in words |
| `src/sync` | The sync engine, and what the public and visitors may see |
| `src/cloud` | Firestore, the session record, staying up to date |
| `src/ui` | Screens, icons, colours |
| `firebase.json` | Hosting settings with the security headers. Nothing has been deployed |

Three rules for everybody who changes this:

- A form says "saved" only after `await db.saved()`. Before that the change is only in memory.
- Every change a person makes goes through `LocalDb`, which writes a note first (`src/data/journal.ts`).
  The note is what survives when the app is closed in the same moment.
- Never turn text into HTML. A test looks for it.

After changing a drawing of the Android app, run `node scripts/convert-pictures.mjs`.

## The same as Android

`tests/scoring.test.ts` holds the Android unit tests with the same numbers. `e2e/android.spec.ts`
compares the text of every visitor screen with `e2e/android-screens.json`, which was written down
from the real Android app with the same invented festival (`tests/demoFestival.ts`).

After changing a visitor screen of the Android app, write it down again:

1. In `app/src/debug/res/values/config.xml` set `firebase_emulator_host` to `127.0.0.1` and
   `seed_dev_data` to `false`, build and install the debug app on an **Android emulator**, and
   undo the two changes. Never use a phone with real data: the script empties the app.
2. Delete `e2e/android-screens.json`, then `node scripts/read-android.mjs text`
3. For pictures: `node scripts/read-android.mjs pictures`, then `npx playwright test
   e2e/android.spec.ts`, then `node scripts/side-by-side.mjs`. They are in `pictures/`, which is
   not in git.
