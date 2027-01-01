# Flavium Arena for iPhone (web app)

The same festival as the Android app, in the browser of an iPhone. The plan, the security
measures and the stages are in [docs/WEB_APP_PLAN.md](../docs/WEB_APP_PLAN.md).

**Stage 1 is built:** the local database, the sync engine, the four tabs, the install files and
the security settings. Only *Discover* and *Sync status* show real data so far. The app is not
online, and it can reach only the Firebase emulators on this computer.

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
| `src/sync` | The sync engine, and what the public and visitors may see |
| `src/cloud` | Firestore, the session record, staying up to date |
| `src/ui` | Screens, icons, colours |
| `firebase.json` | Hosting settings with the security headers. Nothing has been deployed |

Two rules for everybody who changes this:

- A form says "saved" only after `await db.saved()`. Before that the change is only in memory.
- Never turn text into HTML. A test looks for it.

After changing a drawing of the Android app, run `node scripts/convert-pictures.mjs`.
