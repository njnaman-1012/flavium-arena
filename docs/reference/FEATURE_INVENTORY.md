# Feature inventory: native FLAVIUM Arena (`A:\sem5\MAD`, commit `0df7c26`)

Every user-facing feature and business rule of the native app. Each must exist in the Flutter app.
- Each row has an ID; MIGRATION_CHECKLIST.md tracks the migration status by these IDs.
- The details behind each row are in `docs/reference/` (DATA = DATA_AND_PERMISSIONS, SYNC = SYNC_PROTOCOL, SCORE = SCORING_AND_RULES, UI = UI_SPEC).

## A. App shell and visitor experience

| ID | Feature | Native source | Detail |
|---|---|---|---|
| A1 | Onboarding: 3 pages, "Explore the festival" / "Organiser login"; reopenable from More | `ui/main/OnboardingActivity` | UI §1 |
| A2 | Bottom tabs Home, Discover, Matches, More (Back from a tab exits) | `MainActivity` | UI §1 |
| A3 | Sync banner (offline / N pending / syncing / temporarily unavailable) | `MainActivity.showSyncState` | UI §2 |
| A4 | Home: greeting; quick actions (Sports, Live scores, Results, Points tables chooser); hero carousel (2 banners); top-3 medal rows; up to 3 live/upcoming matches; role card per role; first 4 sport tiles | `HomeFragment` | UI §2 |
| A5 | Discover: hero plus all sports as tiles | `DiscoverFragment` | UI §2 |
| A6 | Matches: Upcoming / Results tabs, matches and rounds together, filter sheet (sport; "Assigned to me" for Asoo Core), empty states | `MatchesFragment` | UI §2 |
| A7 | More: profile header; organiser tools by role; My sports (Coach); My branch (CR); Festival links; Settings (Onboarding, About, Change password, Login/Logout); version footer | `MoreFragment` | UI §2 |
| A8 | Visitor (no account) can browse everything public: sports, categories, approved registrations without phones, fixtures, live scores, standings, medals, branches, reports | everywhere | DATA §3 |
| A9 | Database-open failure screen (never crashes; data untouched) | `BaseActivity` | UI §1 |
| A10 | Edit screens warn when the record changed on another device ("Save mine" / "Cancel") | `BaseActivity.watchRecord/saveCarefully` | UI §2 |
| A11 | Busy dialogs, message / confirm / danger dialogs, toasts | `BaseActivity` | UI §2 |

## B. Authentication, accounts and sessions

| ID | Feature | Source | Detail |
|---|---|---|---|
| B1 | Login with role cards (Faculty, Core, Asoo Core, Coach, Branch CR), then email and password; the role must match the account | `LoginActivity`, `AccountStore` | DATA §5 |
| B2 | Online login via Firebase Auth, the `links/{uid}` lookup and the role check on the public user copy | `Cloud.signIn` | SYNC §5 |
| B3 | One live session per account; the "Sign out the other device" takeover; forced logout on takeover | `SessionStore`, `Cloud` | DATA §5, SYNC §5 |
| B4 | Session expiry after 7 idle days; end-reason messages (taken over, expired, password reset, deactivated) | `SessionStore`, `auth/Session` | DATA §5 |
| B5 | Lockout: 5 wrong passwords lock the account for 5 minutes (local login) | `AccountStore` | DATA §5 |
| B6 | First Faculty setup, only for the configured email and only while no Faculty exists | `FacultySetupActivity` | DATA §5 |
| B7 | "Put the festival online": one-time upload by Faculty, resumable | `SettingsActivity`, `Cloud.uploadFestival` | SYNC §4.7, §5 |
| B8 | Accounts and roles: list with role filter; add or edit (name, email, password, role, CR branch); deactivate/reactivate; remove; assign sports (Coach); create online login; password reset (email when online, local otherwise) | `UsersActivity` | DATA §3, §5 |
| B9 | Change own password | `BaseActivity` | DATA §5 |
| B10 | Logout privacy: after logout the device keeps public data only | `Cloud.signOut` | SYNC §5 |
| B11 | Password rules (8+ characters, a letter and a digit); PBKDF2-SHA256 with 120k iterations | `PasswordUtil` | DATA §5 |

## C. Roles and permissions (all enforced in the repository and again in the Firestore rules)

| ID | Feature | Detail |
|---|---|---|
| C1 | Faculty: everything, including branches, settings, the admin log, every account and assigning coach sports | DATA §3 |
| C2 | Core: sports, categories, registrations, fixtures, scoring; accounts of Asoo Core (and Branch CR if allowed); finalising if allowed | DATA §3 |
| C3 | Coach: an admin only inside the assigned sports (categories, registrations, fixtures, scoring, finalising) | DATA §3 |
| C4 | Asoo Core: scores only the matches and rounds assigned to it while not final; reads private registrations and score history | DATA §3 |
| C5 | Branch CR: registrations of its own branch only (create PENDING; edit or delete until approved; logo after approval) | DATA §3 |
| C6 | Visitor: read-only public data | DATA §3 |
| C7 | Settings switches: "Cores may finalise results", "Cores may appoint Branch CRs" (Faculty only) | DATA §4 |
| C8 | Admin log (Faculty only): account, role, settings, branch and rule changes | DATA §10 |
| C9 | Account guards: no self role change, deactivation or removal; at least one active Faculty; one active CR per branch; no deactivation or role change with open assigned matches; no removal when referenced in history | DATA §3 |

## D. Branches

| ID | Feature | Detail |
|---|---|---|
| D1 | Branch list (everyone); Faculty sees Edit, Add and removed branches | DATA §6, UI |
| D2 | Add or edit a branch (name unique, code 1–8 upper-case); renaming rebuilds team names | DATA §6 |
| D3 | Remove (deactivate) and restore a branch; data kept; refused while an active CR exists | DATA §6 |
| D4 | Branch page: summary (entries, pending, rejected, sports, open fixtures, W/D/L, medals), register button, medals, teams, fixtures, downloads | UI §2 |

## E. Sports and categories

| ID | Feature | Detail |
|---|---|---|
| E1 | Sports list with search; add from the catalogue (15 templates) or as a custom sport; rename/describe; delete (only with no categories) | SCORE §1 |
| E2 | Categories per sport; add or edit with a preset ("Start from") and a dynamic rule form (shown and hidden fields, validation) | SCORE §1.1–1.2 |
| E3 | Category detail: rules shown, links to registrations, fixtures/rounds and standings, edit, delete | UI |
| E4 | Rules lock once matches have started (Faculty may still change, audited) | SCORE §1.2 |
| E5 | Registration limits per category: deadline, teams per branch per year, max entries | DATA §7 |

## F. Registrations

| ID | Feature | Detail |
|---|---|---|
| F1 | Registrations list per category: search, status filter (staff, managers, CR) | UI |
| F2 | Register or edit: branch, year 1–4, team label, members (validated count, no duplicates) or participant name, contact person, phone (private), logo | DATA §7 |
| F3 | Approve, reject, delete with the permission rules; an entry used in fixtures stays approved | DATA §7 |
| F4 | Public sees approved entries without phone numbers | DATA §3 |
| F5 | Logo-only mode for a CR after approval; image scaled to max 512 px | UI |

## G. Fixtures and match management

| ID | Feature | Detail |
|---|---|---|
| G1 | Fixtures list (one category or the whole festival): search, status filter, "Assigned to me" | UI |
| G2 | Add or edit a fixture: two approved entries, date, time, venue, round, assigned Asoo Core, CricHeroes link (cricket) | SCORE §4 |
| G3 | Delete a fixture (cascades its periods, events and history) | SCORE §4 |
| G4 | Match detail: scoreboard, status pill, caption per engine, provisional banner, set/innings breakdown, events, details card (Scorer and Last updated for organisers only) | UI |
| G5 | Match status changes (5 statuses); final results frozen | SCORE §4 |

## H. Live scoring (critical)

| ID | Feature | Detail |
|---|---|---|
| H1 | SCORE engine: + / − per side, every tap saved at once, never below 0, only while LIVE; period spinner; "Score details" (exact score, note, shoot-out) | SCORE §2–3 |
| H2 | SETS engine: + / − on the current set or game only; automatic set and match completion; "Correct a set" including the tie-break; point-by-point lawn tennis (deuce/advantage, no-ad, tie-break, match tie-break) | SCORE §2 |
| H3 | RESULT engine (chess): A won / Draw / B won | SCORE §2 |
| H4 | CRICKET engine: innings totals (runs, wickets, overs, balls, extras); target and margin text; "Open Live Score" (CricHeroes link) | SCORE §2 |
| H5 | Match events (goal, cards, …) with minute and player, shown when `track_events` is on | SCORE §3 |
| H6 | Score history (who, when, old → new, reason), visible to organisers only | SCORE §3 |
| H7 | Finalise; reopen with a reason; correct a final result with a reason; "Cores may finalise" switch | SCORE §3 |
| H8 | Optimistic version check: a concurrent edit is refused and the latest score shown; on sync, the first writer wins | SCORE §3, SYNC §4 |

## I. Heats and finals (athletics and swimming)

| ID | Feature | Detail |
|---|---|---|
| I1 | Rounds list (heats and the final); schedule or edit a round (heat number, date, time, venue, scorer) | SCORE §5 |
| I2 | Entrants with lanes or throwing order; add and remove | SCORE §5 |
| I3 | Enter times ("12.34", "1:02.35"), attempts with distances or fouls, DQ/DNS/DNF | SCORE §5 |
| I4 | Automatic ranking (shared positions), qualifiers, fastest losers, second-best tie-break | SCORE §5 |
| I5 | Create the final from the heats; make results official; reopen with a reason; result history | SCORE §5 |

## J. Standings and medals

| ID | Feature | Detail |
|---|---|---|
| J1 | League table (columns per engine; points, difference, scored, name) from official results only | SCORE §6 |
| J2 | Knockout view by round ("Went through") | SCORE §6 |
| J3 | Race or throw placings of the final | SCORE §6 |
| J4 | Medals per category (3/2/1/0 by rule; final / third place / league / official final round) | SCORE §7 |
| J5 | Medal table: active branches, G>S>B ranking, shared ranks; "Medals won" list; branch medals | SCORE §7 |

## K. Reports and downloads

| ID | Feature | Detail |
|---|---|---|
| K1 | CSV exports (role-filtered, formula-injection guard): branch list, medal table, all registrations, fixtures, per branch, per category, event results | SCORE §8 |
| K2 | PDF reports: festival report, branch report | SCORE §8 |
| K3 | Reports screen plus a download action on list screens | UI |

## L. Sync and offline (critical)

| ID | Feature | Detail |
|---|---|---|
| L1 | Automatic connection: join the online festival on first launch; reconnect on foreground and network return | SYNC §5 |
| L2 | Outbox: every local change queued by triggers, sent one row per transaction, parents first | SYNC §2, §4 |
| L3 | Live listeners per role scope; cache replays ignored; relisten after an error (30 s) | SYNC §3 |
| L4 | Conflicts: the server wins; dependents dropped; notices shown; lost acknowledgements recognised | SYNC §4 |
| L5 | Retries: refused 3× with jitter; unavailable with back-off 5/10/20/40/60 s | SYNC §2, §5 |
| L6 | Public and private split (no phone or email leaves for the public) | SYNC §1.6 |
| L7 | Sync status screen (read-only) and the More row value | UI |
| L8 | Logout keeps public data only; account changes re-scope reads | SYNC §5 |
| L9 | Recovery after a restart with queued changes | SYNC §4 |

## P. NEW: GYM — Powerlifting (owner requirement 2026-10-31; not in the native app)

Design and the owner's final decisions of 2026-10-31: SCORE §7a. Builds on the existing event tables, engine pipeline, medal code and sync. It has no separate architecture and adds no new role.

| ID | Feature |
|---|---|
| P1 | Catalogue template "GYM — Powerlifting" (engine POWERLIFTING) with presets Men's / Women's / Open; individual lifters; exactly three events: Squat, Bench Press, Deadlift (not gymnastics) |
| P2 | Configurable categories: gender and weight division (min/max body weight in whole kg, 0 = no limit; a weight W fits when min < W ≤ max). One category per division; nothing hard-coded |
| P3 | Competition = one final round per category; lifters = approved registrations of that category; lifting order |
| P4 | **Weigh-in:** actual body weight recorded (kg, 2 decimals, stored as kg × 100 in `event_entries.time_ms`), validated against the division, audited, locked when official; attempts only after a valid weigh-in |
| P5 | Attempt entry: 3 events × 3 attempts (numbers 1–9), weight in kg (2 decimals, stored as kg × 100) plus success/failure; failed attempts kept with their weight and never deleted; entered in order; **within an event each attempt is at least as heavy as the previous one** (failed ones included; a correction may not break the order either; owner decision 2026-11-01); corrections update the same attempt and are audited; allowed until official |
| P6 | Automatic best squat / bench / deadlift (successful only; **0 kg when all three fail, no disqualification**), total, and ranking within the category: higher total first, **equal totals → lighter lifter first**, equal total and body weight → shared position (existing convention) |
| P7 | Official declaration and reopening with a reason (existing round flow); results locked when official |
| P8 | Medals from the official final via the existing medal code; branch medal table updates automatically; **a lifter with a total of 0 kg stays in the ranking but receives no medal** (owner decision 2026-11-01) |
| P9 | Permissions: existing roles (configure: Faculty/Core/Coach of the sport; weigh-in and attempts: assigned Asoo Core or managers; register: Branch CR for their own branch; public read) |
| P10 | Offline entry and sync through the existing outbox, revision protocol, conflicts and audit |
| P11 | Validation: max 3 attempts per event, no duplicate attempt number, positive weights with at most 2 decimals, correct lifter/event/category, division check, official lock |
| P12 | Tests: the 28 owner-listed cases (successful and failed attempts, best lift, all failed, zero best, total, invalid / negative / over-precise weight, attempt limit, duplicate attempt, participant and event association, division validation, category assignment, gender separation, category ranking, higher total, lighter tie-break, equal total and body weight, medals, branch medals, offline entry, sync, conflict, official lock, roles, unauthorised result change) |

## M. Release and quality

| ID | Feature |
|---|---|
| M1 | No sample data, test accounts or dev UI in release builds (the native app moved these into the debug source set) |
| M2 | Signed release with the upload key; app icon = FLAVIUM Arena logo (adaptive icon, Play Store 512 px icon) |
| M3 | Backup and device transfer exclude local data (`data_extraction_rules.xml`) |
| M4 | Test suites: 97 unit tests and 108 instrumented tests, including 31 Firestore-emulator rule tests |
