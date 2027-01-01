# Flavium Arena for iPhone: web app plan

Status: stages 1 to 3 are built (1 January 2027), logos as option A (they come with stage 6). Android 2.1 is planned but
**not built**. Nothing in the live Firebase project has been changed. Each later stage waits for
its own approval.

## 1. In short

- iPhone users open a link in Safari, tap *Add to Home Screen*, and get Flavium Arena with
  its icon, full screen. Android users keep the Android app.
- Both use the **same Firebase project, the same data and the same accounts**. There is no
  second database and no copying between the two.
- The Firestore rules get two small additions before the launch, after every organiser has
  Android 2.1 (section 6).
- Hosting is free. The free plan's **daily reading limit is too small for a busy festival
  day**, even for Android alone (section 8).
- How the app and the students' data are protected is in section 10.

## 2. Technology

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript | Finds mistakes before they reach a phone |
| Screens | React, built with Vite | Well known, fast, easy to find help for |
| Data and login | Firebase web library (Firestore, Authentication) | The same services as Android |
| Offline copy | IndexedDB, the browser's own database | Takes the place of SQLite |
| Install and offline start | Web manifest and service worker | Needed for the Home Screen app |
| PDF | jsPDF, made on the phone | No server needed |
| Excel and CSV | Our own reader, carried over from Android | Same results from the same file |
| Hosting | Firebase Hosting, in the project `flavium-arena` | Free, secure address, same console |

The code goes in a new folder `web/` in this repository. The rules, the sport templates and
the reference documents then exist only once. The Android build is not affected.

Smallest supported version: **iOS 16.4**. Keeping the screen awake while scoring needs
iOS 18.4 in an installed app.

## 3. Data: how the web app fits the existing structure

Android already does not show Firestore data directly. It keeps its own copy, records each
change in a queue, and sends the changes one row at a time. The rules insist on exactly this.
The web app therefore gets the same engine, rewritten in TypeScript.

| Android | Web app | Stays the same |
|---|---|---|
| SQLite tables (version 9) | IndexedDB, one entry per table, with the same names and columns (Safari stores many small entries very slowly) | Table names, columns, ids |
| `sync_outbox`, `sync_rows`, `sync_state` | Three stores with the same job | Queue order, revisions |
| `SyncEngine` | `syncEngine.ts` | Parents first, conflicts, notices |
| `FirestoreRemoteStore` | `remoteStore.ts` | `festivals/main`, `pub`, `priv`, `links`, `sessions` |
| `Cloud` | `cloud.ts` | Login, one device, retries after 5, 10, 20, 40, 60 s |
| `AccessControl` and the stores | The same checks in TypeScript | Permissions and messages |
| `scoring/*` | The same calculations in TypeScript | Scores, standings, medals |

Points that need care:

- **Every row is sent with all its columns.** The web app keeps columns it does not know, so a
  later Android version cannot lose data through it.
- **Device number.** Android device numbers can be larger than a browser can hold exactly. The
  web app gives itself a smaller one, and never sends another device's number back.
- **Two open tabs** of the same browser would disturb each other. Only one tab works at a
  time; the other says so.
- **Safari and the Home Screen app are two devices** to iOS, with separate storage. Logging in
  to one signs the other out.

### A change can never be lost by closing the app

Safari writes to its database a moment later, and a page that is closed in that moment loses what
was not written yet. On Android this cannot happen: SQLite writes before the button is released.

The web app therefore writes every change of the person twice. First as a short **note** in a
storage that is written at once, before the screen shows the change. Then into the database. Only
when the database has it is the note crossed out. At the next opening, notes that are left over are
done again, in their order, exactly once.

- Tested by closing and reloading at the worst moments, with storage that is full or slow, and in
  a normal (not private) WebKit window.
- If the phone refuses even the note (storage full), the person gets a message instead of "saved".
- A very large import (above about 1 MB) has no note. It says "saved" only after the database has
  everything.
- What no app can promise: that an iPhone keeps the last moment when its battery is pulled or iOS
  itself crashes. A real iPhone is tested in stage 7.

### The three things you asked about

| | How it works, same as Android |
|---|---|
| Offline | The app opens and shows the last data. Changes are kept and sent later. First login needs internet. |
| Two people change one score | The change that reaches the server first stays. The other person is told and sees the newer score. |
| One device per account | The new device asks "Sign out the other device". The old one, Android or iPhone, is logged out. |

One difference: iOS does not let a closed web app work in the background. **Unsent changes go
out the next time the app is opened**, not by themselves. The yellow banner shows how many wait.

## 4. Every screen and feature

Everything below is built, except where the last column says otherwise. The details are in
`docs/reference/FEATURE_INVENTORY.md`; the codes are the ones used there.

| Android screen | What it does | Who | Web app |
|---|---|---|---|
| Onboarding (A1) | Three pages, browse or log in | All | Same, plus how to add it to the Home Screen |
| Home (A4) | Medals, live and next matches, role card, sports | All | Same |
| Discover (A5) | All sports | All | Same |
| Matches (A6) | Upcoming and results, filters | All | Same |
| More (A7) | Profile, organiser tools, settings | All | Same |
| About | App and developer details, as approved | All | Same text and details |
| Login (B1 to B4) | Role cards, email, password, take over, 7 idle days | Organisers | Same |
| First Faculty set-up (B6) | Used once | Faculty | **Not needed**, already done on Android |
| Put the festival online (B7) | Used once | Faculty | **Not needed**, already done on Android |
| Accounts (B8) | Add, edit, deactivate, remove, coach sports, reset | Faculty, Core | Same |
| Change password (B9) | | Organisers | Same |
| Settings, admin log (C7, C8) | Two switches, log | Faculty | Same |
| Branches, branch page (D) | List, edit, remove, restore, summary, teams | All; edit Faculty | Same |
| Sports, catalogue (E1) | Search, add from 15 templates or custom | All; edit Faculty, Core | Same |
| Categories, rules form (E2 to E5) | Presets, rules, locks, deadline | All; edit by role | Same |
| Registrations (F) | List, form, approve, reject | By role | Same; logos see section 9 |
| Fixtures (G) | List, form, delete, assign | All; edit by role | Same |
| Match detail, live scoring (H) | All six ways of scoring, history, official results | By role | Same |
| Heats and finals (I) | Lanes, times, throws, ranking, final | By role | Same |
| Standings (J1 to J3) | League, knockout, placings | All | Same |
| Medals (J4, J5) | Medal table, medals won | All | Same |
| Reports (K) | CSV and PDF | All, by role | Same; saved with the iOS share sheet |
| Import | CSV and Excel, registrations and fixtures | Faculty, Core | Same |
| Sync status (L7) | Waiting changes, last exchange | All | Same |

Powerlifting is not included, because the Android app does not have it.

### Newer behaviour that is included

- **The eight fixes:** a category stays in its sport; a rules change is logged only when saved;
  an account that recorded match events cannot be deleted; throws are measured and races are
  timed; an old device never ends the new device's session; scores need a live or completed
  match, statuses follow an order, and an official result must be reopened before deleting;
  super over and chess tie-break; a league shoot-out counts as a win and a loss.
- **Year from the branch:** filled in from the branch name, a mismatch is an error, and the
  year is never shown twice.
- **Date TBD** for fixtures, in the form, lists, import and reports.
- **Flexible import:** good rows are saved and bad rows skipped; loose names; each unclear name
  asked once; a missing category added only after confirmation; *Import anyway* after a
  deadline; skipped rows saved as CSV. Nothing is guessed.

## 5. Look

- Same colours (indigo `#4B35D9`, lavender, white cards), the four bottom tabs, icons, sport
  pictures, logo and wording. Light design only, as on Android.
- Designed for iPhone widths first, with room for the notch and the home bar. Large − and +
  buttons for scoring.
- Text uses the iPhone's own font, so letters look slightly different from Android.
- A back arrow on every inner screen, because iPhones have no back button.

## 6. Firestore rules

The live rules work for the web app as they are: they check the account, its role, its device
and the shape of each row, whoever sends it. Before the launch they get two small additions:
the tightening below, and a place for logos (section 9). I write them in a separate file,
`firestore.next.rules`, test them with the emulators, and **nothing goes live without your
"yes"**.

### What is tightened

| | New rule | Who it affects |
|---|---|---|
| 1 | The sport of an existing category cannot change | Faculty, Core (a Coach already cannot) |
| 6a | An official fixture or event cannot be deleted, nor its sets, goals, entrants, throws or history. It must be reopened first | Everyone |
| 6b | A row that says *Upcoming* has no score, and an official result is *Completed* | Everyone |

**Why 6b is not the full status order.** A phone without internet sends only the final state.
A match that went Upcoming, Live, Completed while offline arrives as *Upcoming to Completed*.
A rule that demands every step would refuse correct work. So the rule refuses only what no
correct path can produce; the apps check each step. Old rows that already break 6b stay
editable, so that somebody can correct them.

The other fixes (2, 3, 4, 5, 7, 8) stay in the apps: rules cannot search other rows, and
calculations such as the table are not stored. *Import anyway* needs the deadline to stay out
of the rules.

### Version 2.0 is not enough: Android 2.1 is needed first

I found this while reading the sync code. If a phone **reopens and deletes** an official fixture
before it has sent the reopening, the server sees only the deletion, and rule 6a refuses it.
Android 1.0 and 2.0 then try to put a set or history line back before its match is back. That
fails, and is tried again and again: **nothing that phone saves afterwards would be sent.**

Android 2.1 (stage 6, **not built yet**) therefore gets three small corrections, which the web app
has from the start:

- deleting waits until the reopening has reached the server;
- a goal or set that was removed *before* a result became official is sent before that result,
  because afterwards rule 6a would refuse it;
- a refused row is put back together with the match it belongs to, and never blocks the queue.

One small limit follows: after reopening a result and removing something without internet, it
can be made official again only once the reopening has reached the server. The app says so.

So the tightening comes **after every organiser is on 2.1**, not 2.0.

### How you confirm that nobody is on an old version

Neither 1.0 nor 2.0 tells the server its version. Version 2.1 and the web app add it to the
device name they already store, for example `Pixel 7a (app 2.1)`. The live rules allow that.

1. Send every organiser the 2.1 APK. It installs over the old one.
2. Each organiser opens the app **with internet**, and checks *More > Sync status*: **0 changes
   waiting**. Only then do they update. Unsent changes survive an update too, but this way none
   are left in an old version.
3. In the Firebase console open *Firestore > festivals > main > sessions*. Each line is one
   signed-in account. **Every name must end in `(app 2.1)` or `(web …)`.** A name without it is
   1.0 or 2.0. The web app will show Faculty this check list in plain words.
4. An account whose phone is lost or silent: ask for its password to be reset. An organiser who
   is logged out must log in with the new version to appear again.
5. Visitors do not matter: they cannot write.

**What could still be lost:** if an old phone appears later with unsent work, its normal
changes (scores, registrations, fixtures) are accepted as before. Only the three things above
are refused, and the server's version stays. Nothing already on the server is lost.

**How it is tested:** the new rules against the emulators with every existing rule test, new
tests for 1, 6a and 6b, the offline cases above, and Android 2.1 with real unsent changes. The
old rules are kept, so going back takes one command.

## 7. The ready-made public file

One file, `public.json`, on Hosting. A first visit loads it instead of about 1,500 rows from
Firestore. **Measured with your files** (1,045 registrations, 268 fixtures, 2 sets for each):

| | Size sent to the phone |
|---|---|
| Public file, without logos | **85 KB** (316 KB unpacked) |
| The same with a 5 KB logo in every registration | 3,976 KB |

### Every field in it

| Table | Fields |
|---|---|
| (head) | format number, revision, time it was made |
| branches | id, name, code, active |
| sports | id, name, description, template_key |
| categories | id, sport_id, name, type, min_size, max_size, deadline, format, pts_win, pts_draw, pts_loss, engine, rules |
| registrations, **approved only** | id, category_id, name, branch_id, year, team_label, members; for teams also contact_name (shown as "Team captain") |
| matches | id, category_id, team_a_id, team_b_id, match_date, match_time, venue, round, status, score_a, score_b, score_note, is_final, external_url, current_period, pen_a, pen_b |
| match_periods | id, match_id, number, side, score_a, score_b, wickets, balls, extras, tb_a, tb_b, pt_a, pt_b |
| match_events | id, match_id, minute, side, type, player, created_at |
| event_rounds | id, category_id, stage, heat_number, event_date, event_time, venue, status, is_final |
| event_entries | id, round_id, registration_id, lane, time_ms, result_status, position, qualified, best_cm |
| event_attempts | id, entry_id, number, distance_cm, foul |

**Personal data in it:** names of participants, team members, captains and scorers of goals.
Visitors already see exactly these in the Android app.

**Not in it:** phone numbers, emails, all accounts, who scores a fixture, who changed something
and when, pending or rejected registrations, histories, the activity log, settings, coach
sports. This is stricter than the public part of Firestore, which also holds the names of
organisers and who scores a match. The web app removes those for visitors too, whichever way
the data arrives. The list is fixed in the code: a new column is left out until somebody adds
it on purpose, and a test fails if anything else appears.

### How later changes reach people

The file carries the revision number at which it was made, say 5,000.

1. The app loads the file and asks Firestore for everything **after 5,000**.
2. An edit made later has a higher number, so it arrives and replaces the row.
3. A deletion is not a missing row but a marker with its own, higher number. It arrives the same
   way and the row disappears. The same happens when an approval is taken back.
4. From then on changes arrive live. People who already have the app never load the file again.

So an old file is never wrong on screen, it only costs more reads. If the file is missing,
damaged or newer than the server, the app ignores it and reads from Firestore.

One limit: a deleted name stays **inside the file itself** until it is renewed. So renew it after
removing somebody for privacy reasons. Hosting keeps old versions for going back; I will set it
to keep only the last two.

### Who renews it

**You**, on your computer, with one command that makes, checks and uploads the file. When: after
a big import, after removing somebody's data, and each morning of the festival. It needs about
1,500 reads. Forgetting it breaks nothing. Doing it automatically is possible later, but needs
an upload key stored at GitHub, which I do not recommend now.

## 8. Cost: a busy festival day

### What one action costs

Counted from the code and the rules. The emulators do not count reads, so these are
estimates; the Firebase console shows the truth after a normal day.

| Action | Reads | Writes |
|---|---|---|
| One score change, by the scorer | About 28 (the change, its history line, and the checks by the rules) | 4 to 6 |
| The same change, for each visitor watching | 1 to 2 | |
| The same change, for each organiser online | 2 to 3 | |
| First start on Android | About 1,800 in mid-festival | |
| First start on the web, with the file | Only what changed since the morning | |
| Login of an organiser | About 3,100 | |

### One busy day, Android and web together

25 fixtures with 50 score changes each, 15 organisers, 350 returning visitors, 130 new ones.

| | Reads |
|---|---|
| Scoring: 1,250 changes | 35,000 |
| 15 organisers following half of it | 24,000 |
| 10 organiser logins | 31,000 |
| 200 registrations or fixtures edited | 8,000 |
| 200 returning Android visitors (700 each) | 140,000 |
| 30 new Android installations | 54,000 |
| 150 returning web visitors (700 each) | 105,000 |
| 100 new web visitors, with the file | 70,000 |
| **Together** | **about 467,000** |
| Free each day | 50,000 |

Writes: about 8,500 of 20,000 free. Data sent: about 0.3 GB, of 10 GB free each month.

### What it means

- **The free plan cannot carry such a day.** Scoring alone uses 35,000, even if nobody watches
  and there is no web app. Without the web app the day still needs about 290,000.
- When the 50,000 are used up, **all reading and writing stops for both apps** until midnight in
  California, about 1:30 pm in India in winter. Work is kept on the phones and sent later.
- **With the paid plan (Blaze)** the day costs about **$0.13** at the listed base price of $0.03
  per 100,000 reads, or about $0.25 if your region costs double. Five times as many people:
  about $0.70 to $1.40. The price for your region must be checked in the console.
- Blaze needs a payment card. A budget alert sends an email but **does not stop** the spending.

Without the file, the 100 new web visitors would need about 220,000 reads instead of 70,000.

**Hosting** is free up to 360 MB a day. A first visit needs about 0.5 MB (app, public file,
logo list, about 30 logos), so about 700 first visits a day. Later visits need almost nothing.

**Recommendation:** use the free plan while building, which costs nothing because everything
runs on the emulators. Switch to Blaze with a budget alert before the first festival day. I
will not switch anything on.

## 9. Team logos (option A)

**Today** a logo is saved only on the phone that chose it; the server gets the path of a file
on that phone. So nobody else can see it.

My first idea, a picture inside the registration, is **not good enough**: an older Android
version replaces that field with its own path when somebody chooses a logo there, and every
phone would load all logos with the registrations. So logos get **their own place**.

| | |
|---|---|
| Where | `festivals/main/logos/{registration id}` in Firestore. Older Android versions do not know it, so they **can neither read, change nor erase it** |
| Picture | 128 × 128 points, JPEG, white behind transparent parts. At most 12 KB, checked by the app and the rules |
| Size | Measured on 13 pictures: 2.8 KB on average, 4.7 KB at most |
| **All 1,045 registrations with a logo** | **about 2.9 MB** together (321 teams only: about 0.9 MB) |
| Who may set it | The same people as today: Faculty, Core, Coach of the sport, Branch CR of the branch |
| Who may read it | Everyone once the registration is approved; before that only organisers |

**Keeping it light.** The public file contains no logos. When it is renewed, each logo is put on
Hosting as a small file of its own, plus a list that says which registration has which logo
(29 KB if all 1,045 have one). A phone loads only the logos it shows, about 30 for a long list,
and keeps them. That is about 85 KB once for each person, and **no Firestore reads for
visitors**. They see a new logo after the next renewal; organisers see it at once.

**When a registration is removed or rejected**, its logo is no longer shown, and it leaves
Hosting at the next renewal.

**Android update (2.1): a stage of its own, stage 6. Not built yet.** It contains:

- showing the shared logos, from the same list and files;
- sending a chosen logo to the new place, also for logos already chosen on that phone;
- its version in the device name, and the three corrections for official fixtures (section 6);
- saved logos for offline use, no change to the database that could touch existing data.

Same key, same application id, installs over 1.0 and 2.0. Phones on 2.0 keep showing initials.

**Tests:** edit, approve and choose a logo with a 2.0 build while a shared logo exists, and prove
that it is unchanged; refuse wrong roles, other branches, too large pictures and anything that
is not a JPEG.

## 10. Security

"Stage" is where it is built; everything is tested again in stage 7.

| Topic | How | Stage | How it is tested |
|---|---|---|---|
| **Rule enforcement** | The server checks every change; the app's own checks are only for friendly messages. The web app gets no special right | 1, 7 | Changes sent past the app, straight to the emulator, are refused |
| **Roles** | The role comes from the account on the server, never from the phone. The same permission table as Android | 1, 3 | Each role tries allowed and forbidden actions; a person without an account tries everything |
| **Data validation** | Same limits as Android on every form; the local database refuses impossible rows; the rules check the shape of a row | 1, 3, 5 | Wrong, empty, too long and doubled values; the Android validation tests, rewritten |
| **Student privacy** | Phone numbers only for organisers who may see them. Visitors' phones do not even store who scores a match. No analytics, no tracking, no outside fonts. Errors are not sent anywhere | 1, 2, 5 | Search the visitor's whole storage and the public file for phone numbers, emails and accounts |
| **Login protection** | Passwords go only to Firebase and are never stored. One message for wrong email and wrong password. Firebase slows down repeated attempts. 7 idle days, one device. Anyone can create a Firebase sign-in with the public key, but without a link from Faculty it has no rights | 3 | Wrong passwords, a sign-in without a link, takeover, expiry |
| **Clearing at logout** | Everything private is removed: registrations with phones, accounts, histories. If changes are still waiting, the person is told and decides. A next person on the same iPhone finds only public data | 3 | Search the storage after logout |
| **Script injection** | React shows text as text; raw HTML is never used. The content policy allows scripts only from our own address, none written inside the page | 1 | Names such as `<img onerror=…>` in every list; a test that fails when raw HTML is used; the browser refuses an inserted script |
| **Links** | CricHeroes links must be `https` and on cricheroes.com or cricheroes.in, as on Android | 4 | `javascript:` and look-alike addresses |
| **CSV injection** | Exported cells that start with `=`, `+`, `-`, `@` get an apostrophe, as on Android. Imported files are read as text; size and rows are limited | 5 | The Android tests, rewritten, and a damaged and a huge Excel file |
| **Clickjacking** | No other site may show the app in a frame | 1 | A page tries to frame it |
| **Security headers** | Content policy, no framing, no type guessing, no referrer, no camera, microphone or location, HTTPS only | 1 | Headers read from a local server that uses the same settings file (the Hosting emulator leaves them out on Windows); once more on the real address after launch |
| **No secrets** | The Firebase web key is public by design; the rules protect the data. No service account, no password in the code. Until the launch the app can reach only the emulators | 1 | A check searches the code and the finished app for keys and the real project |
| **Activity log** | The same log and score history, written in the person's own name. The rules let nobody change a line | 1, 3, 4 | Try to change, forge and delete a line |
| **Dependency checks** | Few packages, exact versions, a lock file, no install scripts. `npm audit` in the check command | 1 | The check fails on a known serious problem |
| **App Check** | See below | 6 to 8 | See below |
| **Backup and restore** | See below | 5, 7 | See below |

### App Check

App Check makes it harder to use the database without our apps. **If it is enforced today, it
locks out every Android phone**, because 1.0 and 2.0 do not send the proof it wants.

An app from Google Drive has a second problem: Google's check (Play Integrity) by default
accepts only apps from the Play Store. Firebase has a setting for apps distributed elsewhere.
Whether it works with your APK must be **shown, not assumed**:

1. Android 2.1 and the web app send the proof; nothing is enforced. *(Stage 6)*
2. I show you an APK from Google Drive, on a real phone, passing the check, and the console
   counting it as verified.
3. The console shows for at least a week how many requests come without proof.
4. Only when that is close to none do I ask you whether to enforce it. Visitors on 1.0 and 2.0
   would be locked out too, so they must have updated as well.

If step 2 fails, App Check stays off. The rules remain the real protection either way. App Check
needs settings in the live project, so each step needs your "yes".

### Backup and restore

- **Now:** each Faculty or Core phone holds a copy, and Android saves one before it replaces data.
  There is **no** automatic backup on the free plan; Google's needs Blaze.
- **Built in stage 5:** *Download backup* for Faculty: one file with every row Faculty may see,
  including phone numbers and emails. The app warns that it is private. The sign-in accounts
  are saved with a Firebase command on your computer; passwords cannot be read.
- **Restore:** a tool compares the file with the server, shows what it would change, and after
  your "yes" sends the rows through the normal rules. It never deletes what is newer without
  asking. The activity log cannot be rewritten, by design.
- **Test:** fill an emulator, back up, empty it, restore, compare every row.
- **When:** before the rules change, before the launch, and every evening of the festival.
- **With Blaze:** Google's daily backup as well, a few cents at this size.

## 11. What an iPhone web app cannot do

| | |
|---|---|
| Send changes while closed | Only when it is opened again |
| Install from a button | Apple offers no such button; the person uses *Share > Add to Home Screen* |
| Be in the App Store | Not without an Apple developer account and a different kind of app |
| Keep data for ever in Safari | Safari may clear a site not used for seven days. The Home Screen app is exempt from this. Organisers must use the Home Screen app, because unsent changes would be lost too |
| Keep the screen on | Only from iOS 18.4 when installed |
| Update like an APK | Better: it updates itself, with a "New version, tap to reload" message |

## 12. Order of work

I stop after each stage, show you the result, and wait for your "yes".

| Stage | What you get | How it is proven |
|---|---|---|
| 1. Foundation | Project, colours, tabs, installable; the data engine; headers, content policy, checks | The Android sync tests, rewritten, against the emulators |
| 2. Visitor | All public screens, standings, medals, About | Same test data on Android and web gives the same tables |
| 3. Login and management | Accounts, branches, sports, categories, registrations with logos, fixtures, clearing at logout | Every role, allowed and refused actions |
| 4. Scoring | All six ways of scoring, heats and finals, official results | The Android scoring tests, rewritten |
| 5. Files | PDF, CSV, Excel, flexible import, public file, backup and restore | The same files give the same result as Android |
| 6. Android 2.1 (**not built yet**) | The fix for official fixtures (section 6), the version in the device name, for example `Pixel 7a (app 2.1)`, and shared logos (section 9). Same key and application id, no change that touches existing data | Every Android test, new tests for each correction, an update over 2.0 with unsent changes, 2.0 and 2.1 side by side, all on emulators |
| 7. Rules, side by side | The new rules on the emulators; both apps for each role; a real iPhone; App Check trial | Your feature-by-feature pass and fail list |
| 8. Launch | Everyone on 2.1, rules live, then the link and install steps | Each step only after your "yes" |

**Testing.** All work uses the Firebase emulators, never your live data. The Android tests for
scoring, standings, medals, names and import are rewritten with the same inputs and expected
results, so that both apps calculate the same. Automatic screen tests run in WebKit, the
engine of Safari. That is close to an iPhone but not one: **stage 7 needs a real iPhone** for
installing, sharing files, the keyboard and offline use.

**Afterwards.** A change to scoring or rules must be made in both apps. The shared test cases
show when one was forgotten.

## 13. What I need from you, and when

| When | What |
|---|---|
| Done | Approval of stage 1, and option A for logos |
| Stage 6 | A "yes" to build Android 2.1, and another one before it goes to anybody |
| Stage 7 | Somebody with an iPhone for about an hour; an Android phone for the App Check trial |
| Before stage 8 | Every organiser on 2.1; a "yes" for the rules; a "yes" to add a *Web app* and *Hosting* to the Firebase project. The address would be `flavium-arena.web.app`, if it is free |
| Before the festival | The decision about Blaze |

## Sources

Prices and limits were looked up on 1 January 2027 and can change.

- [Firestore billing](https://firebase.google.com/docs/firestore/pricing) and
  [Firestore prices](https://cloud.google.com/firestore/pricing)
- [Firebase pricing](https://firebase.google.com/pricing) and
  [Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing). The second
  page names 10 GB a month for traffic instead of 360 MB a day; the smaller one is used here
- [App Check with Play Integrity](https://firebase.google.com/docs/app-check/android/play-integrity-provider)
  and [its setting for apps outside the Play Store](https://firebase.google.com/docs/reference/appcheck/rest/v1/projects.apps.playIntegrityConfig)
- [Firestore backups](https://firebase.google.com/docs/firestore/backups)
- [Safari's seven-day rule](https://webkit.org/tracking-prevention/)
- [What iOS web apps support](https://firt.dev/notes/pwa-ios/) and
  [the fixed screen-awake problem](https://bugs.webkit.org/show_bug.cgi?id=254545)
