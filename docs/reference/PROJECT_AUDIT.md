# FLAVIUM Arena: project audit (Phase 1)

**Date:** 2026-10-30. **Scope:** read-only.
- Nothing in `A:\sem5\MAD`, Firebase, Git or the empty reference project was changed.
- Detailed specifications are in `docs/reference/`:
  - `DATA_AND_PERMISSIONS.md`
  - `SYNC_PROTOCOL.md`
  - `SCORING_AND_RULES.md`
  - `UI_SPEC.md`

## 1. What exists

| Location | What it is | State |
|---|---|---|
| `A:\sem5\MAD` | **The real native Android app** (Java, XML, SQLite, Firebase). The functional reference | Git `main` at `0df7c26` ("Use the FLAVIUM Arena logo as the app icon"). Clean tree, **1 commit ahead of `origin/main`** (not pushed). Remote `github.com/njnaman-1012/flavium-arena` |
| `A:\sem5\FlaviumArena_Flutter\FlaviumArena` | Called the "existing Android reference project" in the hand-off. In fact an **empty IntelliJ Java project**: an `src` folder with no files, and Git `master` with **no commits** (only staged IDE files) | Not used as a reference. Left untouched |
| `A:\sem5\FlaviumArena_Flutter\flavium_arena` | The Flutter project | Created in Phase 2 (2026-10-31) |
| `A:\sem5\FlaviumArena_Flutter\flavium_arena\docs` | These documents | Written in Phase 1; moved here in Phase 2 |

### 1.1 Native app at a glance

**Size and build**
- 18,494 lines of Java in 107 main files, 43 layouts, 15 unit-test files and 15 instrumented-test files (108 instrumented tests).
- Package and applicationId `in.flavium.arena`; versionCode 1 / 1.0; minSdk 24; compile and target SDK 37; AGP 9.4.1.
- Dependencies: appcompat, material 1.14, Firebase BoM 35 (auth, firestore).
- Release signing comes from `keystore.properties` + `upload-key.jks`, both git-ignored. Upload certificate SHA-256 `D5:AA:2D:F4:…:0A:0C`.

**Configuration**
- Firebase project `flavium-arena`.
- The release build's first-Faculty email (`values/config.xml`) is `<faculty email>`.

**Code layers**
- `ui.*` → `ArenaRepository` (interface) → `SqliteArenaRepository` + stores → SQLite (schema v9).
- `sync/` holds the protocol engine; `cloud/` holds the Firebase adapter.
- `scoring/` and `auth/AccessControl` are pure Java.

**Debug-only code** (`app/src/debug`): DevData, PermissionSelfTest, SelfTestActivity, DevTools, LocalServers (emulator). Release builds hold empty twins.

| Package | Files | Lines | Role |
|---|---|---|---|
| data | 20 | 5379 | SQLite schema and migrations, repository, stores, templates |
| cloud | 2 | 1333 | Firebase connection and the Firestore adapter |
| sync | 7 | 1320 | Sync engine, outbox, public views |
| ui/* | 37 | 7085 | Screens (Activities and Fragments) |
| model | 21 | 1038 | Data classes and rules |
| scoring | 11 | 1015 | Score engines, standings, medals, events |
| export | 4 | 716 | CSV and PDF |
| auth | 2 | 354 | AccessControl, Session |
| util | 3 | 254 | Dates, passwords |

### 1.2 Production Firebase state (read-only check, 2026-10-30)

**Registered apps:** 2 Android apps (`com.example.flaviumarena`, `in.flavium.arena`). **No iOS app.**

**The festival has been set up again since the reset:**
- `festivals/main` exists: `ready = true`, `rev = 16`, new owner uid.
- The public rows are:
  - 1 user (the Faculty account);
  - the 2 settings;
  - deletion markers for 4 sports and 2 categories that were added and then removed.
- So **production now holds real (if minimal) data.** The Flutter app must read and write it without breaking it, and must stay compatible with any native client still installed.

**Rules and indexes:** deployed earlier from `A:\sem5\MAD\firestore.rules` and `firestore.indexes.json` (3 composite indexes on `priv`). Not modified.

## 2. How the app actually works (the essential idea)

1. **The phone's SQLite database is the working copy. Firestore is the shared ledger.**
   - Every screen reads and writes local SQLite through one repository.
   - The repository re-checks permissions on every write; the UI hiding buttons is only cosmetic.
2. **Every change to a shared table is captured by SQL triggers into an outbox.**
   - The sync engine sends each row in **its own Firestore transaction**.
   - That transaction moves a global revision counter (`meta.rev`) by exactly one and names the row it moved for (`last`, `lastPriv`).
   - Each row carries the revision the device last saw. If the server has moved on, the write is a **conflict**: the server copy wins and the user is told.
3. **The Firestore security rules re-implement the whole permission model server-side.**
   - They cover roles, own branch, coached sports, assigned matches, "final results are frozen", write-once history and public copies without phone numbers or emails.
   - They also verify the counter protocol, so a tampered or buggy client cannot corrupt the ledger.
4. **Public and private data.**
   - Visitors read the `pub` collection without signing in.
   - Organisers also read the parts of `priv` that their role allows.
   - Registrations and accounts are written twice: complete in `priv` and reduced in `pub`.
5. **Devices connect by themselves.**
   - Live listeners bring in other devices' changes.
   - Offline changes wait in the outbox and are sent on reconnection with back-off retries.
   - One live session per account is enforced through `sessions/{uid}.dev`.
6. **Sports are data.**
   - A catalogue of 15 templates (all 13 hand-off sports plus Lawn Tennis and Custom) and 6 scoring engines: SCORE, SETS, CRICKET, RESULT, TIMED and MEASURED.
   - Organisers add sports and configure categories with presets.
7. **Results flow:** live scoring, then COMPLETED (provisional), then **finalised** (official, frozen; reopened only with a recorded reason). Standings and medals are **computed** from official results only, never stored.

## 3. Where the hand-off differs from the actual code

These are facts from the code. In every case **the code wins**, as the hand-off says ("verify from the original source").

| Hand-off says | Actual code | Plan |
|---|---|---|
| Reference Android project at `…\FlaviumArena_Flutter\FlaviumArena` | That folder is an empty IntelliJ project; the real app is `A:\sem5\MAD` | Use `A:\sem5\MAD` |
| Emulator "Pixel 9, API 37" | Only AVD: **Pixel_7a**, android-37.2 | Add a Pixel 9 AVD in Phase 2 (local, reversible) and test on both |
| Match statuses LIVE, COMPLETED | **UPCOMING, LIVE, PAUSED, COMPLETED, POSTPONED**, plus the "final/official" flag | Keep all 5 and the final flag |
| Athletics events include "Lawn Tennis" | Lawn Tennis is its own SETS sport (point-by-point tennis). Athletics = track races, relays, discus, shot put | Keep as in code |
| Firestore collections "accounts, branches, sports, categories, registrations, matches, score history" | Not collections: these are **row types** (`t`) inside `pub` / `priv`. The only collections are `festivals/main/{pub,priv,links,sessions}` | Keep the exact layout (it is required by the rules) |
| Core "manages captains" | Captain = **Branch CR** (`CAPTAIN`). A Core may manage Branch CR accounts only while the setting `core_can_appoint_captains` is on | Keep |
| Coach = "faculty members assigned to sports" | COACH is a separate role. Faculty assigns sports to it, and it is an admin only inside those sports | Keep |
| "Faculty manages coaches; assigns Core/Asoo Core" | Faculty manages every role. Core manages Asoo Core accounts (and Branch CR accounts if allowed) | Keep |
| "Production festival intentionally reset … starts empty" | It was reset and **set up again** (1 Faculty account, settings, removed test sports) | Treat as real data. Never reset it |
| Medal system | Counts only, ranked gold > silver > bronze, active branches only, team medal counts once | Same, no points |

## 4. Architecture recommendation for Flutter (needs approval)

**Recommendation: port the native local-first architecture to Dart, keeping the same SQLite schema (v9, including triggers) and the exact same Firestore protocol.**

Why:
1. **The production rules are the protocol.**
   - The rules accept only one row per transaction, an exact `+1` counter step tied to the `last` row, exact field sets and value types, public copies without phone or email, and `dev` matching the session.
   - Using Firestore directly from widgets (the usual Flutter style) would be refused or would need rule changes, which are not allowed.
2. **Offline correctness.**
   - Firestore's offline cache cannot run transactions offline and cannot express "my unsent change lost to a newer server version, so drop it and its history and tell the user".
   - The hand-off explicitly asks not to rely on it. The native outbox engine is proven by 108 instrumented tests, including the emulator rule tests.
3. **Safe update path.** With the same applicationId and schema, a Flutter build installed over the native app can open the existing `flavium_arena.db` (sqflite uses the same `databases/` folder on Android). Pending offline changes and the device id are kept.
4. **Testability.**
   - The repository, rules, scoring, standings, medals and sync engine are pure Dart over SQLite. They can be unit-tested on Windows with `sqflite_common_ffi`.
   - The sync engine can be tested against a fake remote (as the native `FakeRemote`) and against the Firebase emulator.

**Proposed stack (minimal dependencies):**
- Firebase: `firebase_core`, `firebase_auth`, `cloud_firestore` (memory-only cache, like the native app).
- Local database: `sqflite`, with `sqflite_common_ffi` as a dev dependency for host tests.
- `connectivity_plus` (network changes), `shared_preferences` (session id, remembered user).
- `flutter_riverpod` for dependency injection and state. Chosen over Bloc because:
  - the app is many screens reading one repository and re-reading on change events;
  - Riverpod providers map 1:1 to "repository + change notifications" with far less boilerplate;
  - it is easy to override in tests.
- `go_router` for routing with role guards.
- `intl` for dates. PBKDF2 for the local password check via `package:crypto` (same parameters as native).
- Later and only when needed: `image_picker` (registration logos), `file_saver` / `share_plus` and `pdf` (exports), `flutter_launcher_icons` and `flutter_native_splash` (dev only).

**Proposed identity:**
- Android applicationId `in.flavium.arena`: the Flutter app becomes the next version of the native app and is signed with the same upload key.
- iOS bundle id `in.flavium.arena`.
- Dart package name `flavium_arena`.
- Note: `in` is a reserved word in Kotlin. The Android Kotlin source package must differ (for example `arena.flavium.app`), while `applicationId` stays `in.flavium.arena`. This is a Phase 2 detail with no user impact.

**Proposed phase adjustment:**
- The hand-off orders the work UI (4) → Firebase (5) → roles (6) → modules (7) → sync (8).
- Because every screen sits on the repository, I suggest building the **domain and local data layer first** (part of Phase 3, with unit tests), then the UI on top of it.
- Firebase and the sync engine follow as one block (Phases 5 and 8 together), since the auth flow, the rules and the sync protocol are inseparable.
- The hand-off's acceptance criteria per phase stay the same; only the order of work inside Phases 3–8 changes.

## 5. Native bugs and gaps found during the audit (fixing them needs the owner's choice)

| # | Issue | Proposal |
|---|---|---|
| 1 | A Core/Coach can move a category to another sport locally (the rules forbid it for a Coach) | Fix: sport fixed on edit |
| 2 | A RULES_CHANGED audit row is written even when the save then fails | Fix: write it inside the transaction |
| 3 | `deleteUser` ignores `match_events.created_by`, giving a raw constraint error | Fix: block with a clear message |
| 4 | Athletics Discus/Shot Put presets lose the MEASURED engine when saved through the UI | Fix: keep the preset's engine |
| 5 | After a session takeover, the old device's logout deletes the **new** device's session doc | Fix: delete only if `dev` is ours |
| 6 | `updateScore` does not require LIVE; `setMatchStatus` has no state machine; official results can be deleted | Keep as is (behaviour), unless the owner wants it tightened |
| 7 | Tied knockout cricket and drawn knockout chess cannot be finalised (no super over or tie input) | Keep; note as a known limitation |
| 8 | League standings ignore penalties (a match won on penalties counts as a draw) | Keep (documented behaviour) |

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Protocol mismatch with the deployed rules | Writes refused in production | Run every write path against the Firebase emulator with the real `firestore.rules` before touching production. Port the native emulator tests |
| Production holds real data | Data loss | No production writes until Phase 5 sign-off. Production tests only with explicit approval, on throwaway records that are restored afterwards (as in October) |
| Native clients still installed (phone, emulator) | Two clients writing at once | Same protocol, so both stay compatible |
| iOS without a Mac | Cannot build or sign iOS locally | Shared code is written on Windows. Builds go through a cloud macOS service (Codemagic free tier or GitHub Actions). Signing needs the Apple Developer Program (US$99/year): **owner decision** |
| Phone USB/ADB instability | Slower device tests | Use the emulator for most work. Phone tests in short sessions with the owner's help |
| Size (about 18k lines to port) | Many sessions | Strict phase-by-phase delivery, with PROJECT_PROGRESS.md kept current |

## 7. Decisions needed from the owner before Phase 2

1. Approve the **architecture** in §4: a port of the local-first engine with the same schema and protocol.
2. Approve the **identity**: applicationId and bundle id `in.flavium.arena`; Dart package `flavium_arena`.
3. Approve the **phase adjustment** in §4.
4. Choose for the **native bugs** in §5 (recommended: fix 1–5, keep 6–8).
5. Approve updating the stale `sdk.dir` in `A:\sem5\MAD\local.properties` (an untracked machine file), so the native app can still be built for comparison.

Approvals needed later (not now):
- registering an iOS app in Firebase (Phase 5/11);
- any production Firestore test write (Phase 5/8);
- an Apple Developer account or cloud macOS build minutes (Phase 11);
- publishing.
