# Flavium Arena for iPhone: web app plan

Status: **plan only, waiting for approval** (1 January 2027). No web app code exists yet,
and nothing in Firebase has been changed.

## 1. In short

- iPhone users open a link in Safari, tap *Add to Home Screen*, and get Flavium Arena with
  its icon, full screen. Android users keep the Android app.
- Both use the **same Firebase project, the same data and the same accounts**. There is no
  second database and no copying between the two.
- **The Firestore rules do not have to change** to launch (section 6).
- Hosting is free. The one real risk is the free plan's **daily reading limit**, which the
  Android app already shares (section 7). Please read that section before deciding.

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
| SQLite tables (version 9) | IndexedDB stores with the same names and columns | Table names, columns, ids |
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

**To launch: no change.** The rules check the account, its role, its device and the shape of
each row. They do not care whether an Android app or a web app sends it.

Do they enforce the new behaviour? Mostly not. The apps do:

| Behaviour | Do the rules enforce it now? | Could they? |
|---|---|---|
| 1. Category stays in its sport | For a Coach, yes. For Faculty and Core, no | Yes, easily |
| 2. Rules change logged only when saved | No | No, rules cannot check this |
| 3. Account with match events is kept | No | No, rules cannot search |
| 4. Throws measured, races timed | No | Not worth it |
| 5. Old device keeps its hands off the session | No, app only | Not for a deletion |
| 6a. Official fixture cannot be deleted | No for Faculty, Core and Coach; Asoo Core can never delete | Yes |
| 6b. Status order, score only when live | No | Partly |
| 7. Super over and tie-break | No | Not worth it |
| 8. League shoot-out | Only a calculation | Nothing to enforce |
| Deadline, year, TBD, import | No | Not wanted: *Import anyway* must work |

This only matters if somebody uses a modified app **and** has an organiser password. Such a
person still cannot do more than their role allows.

**Recommendation:** launch without touching the rules. Later, when no phone uses version 1.0
any more, tighten 1, 6a and 6b in one careful change. Doing it now would make version 1.0
phones lose changes, because that version still allows these actions. It would be tested with
the emulators and need your separate "yes".

## 7. Cost and the free plan

| Free each day | Amount | Enough? |
|---|---|---|
| Firestore reads | 50,000 | **Not surely, see below** |
| Firestore writes | 20,000 | Yes, about 3,000 to 5,000 score taps |
| Hosting traffic | 360 MB | Yes, about 500 first visits |
| Hosting storage | 10 GB | Yes |
| Login with email | Free | Yes |

Android and web share these amounts. **When the reads are used up, everything stops for both
apps, including scoring reaching other phones**, until about 1:30 pm Indian time in winter
(midnight in California). Work is kept on the phones and sent afterwards.

Where reads go (estimates from your files: 1,045 registrations and 268 fixtures):

| What happens | Reads |
|---|---|
| A new visitor loads the festival | About 1,400. So about **35 new visitors** use up a whole day |
| An organiser logs in | About 2,500 or more |
| One score tap, for the scorer | About 15 to 20, mostly checks by the rules |
| One score tap, for each person watching | 1 to 2 |

What the web app does about it, without changing rules or Android:

1. **A ready-made public copy.** One file on Hosting holds the public data (no phone numbers,
   no emails). A new visitor loads that file and asks Firestore only for what changed since:
   a handful of reads instead of 1,400. The file is renewed with one command, for example
   after an import and each morning of the festival.
2. **Nothing is read while the app is in the background.** When it comes back it asks only for
   what changed meanwhile.

Live scores still cost 1 to 2 reads for each tap and each person watching, as on Android.
For example, 1,200 taps in a day use about 20,000 reads for the scorers, and 50 people who
each see a quarter of them use about 20,000 more.

Even so, a busy day with many Android visitors can pass the limit, because Android phones
still load everything. Two further steps are possible:

- **The paid plan (Blaze).** It keeps the free amounts and charges only what goes over: the
  listed base price is $0.03 per 100,000 reads, and the price for your region has to be
  checked in the console. Extra reads on a busy day would cost cents, not hundreds of rupees.
  It needs a payment card, and a budget alert only warns: it does not stop the spending.
- **A small Android update** that uses the same ready-made file.

**Recommendation:** build on the free plan, and look at *Firestore > Usage* in the Firebase
console after a normal day. Decide about Blaze before the festival, not during it.

## 8. What an iPhone web app cannot do

| | |
|---|---|
| Send changes while closed | Only when it is opened again |
| Install from a button | Apple offers no such button; the person uses *Share > Add to Home Screen* |
| Be in the App Store | Not without an Apple developer account and a different kind of app |
| Keep data for ever in Safari | Safari may clear a site not used for seven days. The Home Screen app is exempt from this. Organisers must use the Home Screen app, because unsent changes would be lost too |
| Keep the screen on | Only from iOS 18.4 when installed |
| Update like an APK | Better: it updates itself, with a "New version, tap to reload" message |

## 9. Team logos need a decision

On Android a team logo is saved **only on the phone that chose it**. Other phones show the
team's initials. So there are no shared logos today that the web app could show.

- **Option A (recommended):** the web app stores a small picture (about 10 KB) inside the
  registration itself. All iPhones see it. Android phones show initials until a small Android
  update. No rule change and no cost for storage.
- **Option B:** the web app shows initials only, and has no logo button.

## 10. Order of work

I stop after each stage, show you the result, and wait for your "yes".

| Stage | What you get | How it is proven |
|---|---|---|
| 1. Foundation | Project, colours, tabs, installable; the data engine | The Android sync tests, rewritten, against the emulators |
| 2. Visitor | All public screens, standings, medals, About | Same test data on Android and web gives the same tables |
| 3. Login and management | Accounts, branches, sports, categories, registrations, fixtures | Every role, allowed and refused actions |
| 4. Scoring | All six ways of scoring, heats and finals, official results | The Android scoring tests, rewritten |
| 5. Reports and import | PDF, CSV, Excel, flexible import, ready-made public copy | The same files give the same result as Android |
| 6. Side by side | Android and web for each role | Your feature-by-feature pass and fail list |
| 7. Launch | Link and install steps | Only after your "yes" |

**Testing.** All work uses the Firebase emulators, never your live data. The Android tests for
scoring, standings, medals, names and import are rewritten with the same inputs and expected
results, so that both apps calculate the same. Automatic screen tests run in WebKit, the
engine of Safari. That is close to an iPhone but not one: **stage 6 needs a real iPhone** for
installing, sharing files, the keyboard and offline use.

**Afterwards.** A change to scoring or rules must be made in both apps. The shared test cases
show when one was forgotten.

## 11. What I need from you, and when

| When | What |
|---|---|
| Now | Approval of this plan, and option A or B for logos |
| Stage 1 | Nothing in the live project: the emulators are enough |
| Stage 6 | Somebody with an iPhone for about an hour |
| Before stage 7 | Permission to add a *Web app* and *Hosting* to the Firebase project. The address would be `flavium-arena.web.app`, if it is free |
| Before the festival | The decision about Blaze |

## Sources

Prices and limits were looked up on 1 January 2027 and can change.

- [Firestore billing](https://firebase.google.com/docs/firestore/pricing) and
  [Firestore prices](https://cloud.google.com/firestore/pricing)
- [Firebase pricing](https://firebase.google.com/pricing) and
  [Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing). The second
  page names 10 GB a month for traffic instead of 360 MB a day; the smaller one is used here
- [Safari's seven-day rule](https://webkit.org/tracking-prevention/)
- [What iOS web apps support](https://firt.dev/notes/pwa-ios/) and
  [the fixed screen-awake problem](https://bugs.webkit.org/show_bug.cgi?id=254545)
