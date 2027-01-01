# Local database schema

**Status:** Phase 4 (2026-11-01). Describes the code in `lib/data/database/` as built and tested. Source of truth for the native side: `A:\sem5\MAD` `data/DbHelper.java` and `sync/SyncSchema.java` (DATA §1, SYNC §4).

## 1. The file

| | |
|---|---|
| File | `flavium_arena.db` (`ArenaDatabase.fileName`) |
| Place on Android | the app's `databases/` folder (`getDatabasesPath()`), the same place as the native app |
| Schema version | **9** (`PRAGMA user_version`), identical to native schema v9 |
| Engine | SQLite through `sqflite` 2.4.5 (on the host in tests: `sqflite_common_ffi` 2.3.7+1) |
| Journal | SQLite default (rollback journal), as natively |

Because the file name, folder, version and schema are the native ones, a Flutter build installed over the native app (same application id `in.flavium.arena`) opens the native database as it is: festival data, sessions, pending sync changes and the device id stay.

## 2. Opening (`ArenaDatabase.open`)

1. **The catalogue is checked first** (`Catalogue.parse` of `assets/sport_templates.json`). A damaged catalogue is refused with `StorageException` **before the file is touched**.
2. **New file:** `Schema.create` builds every table, index and trigger, seeds the two settings and loads the catalogue. **No festival data** (no branches, sports or accounts): Faculty adds them, or the device downloads the online festival (Phase 5–6).
3. **Older file (1–8):** `Schema.upgrade` runs the native steps one after the other (§8). Creation and every upgrade step run in **one exclusive transaction** that sqflite opens around `onCreate` / `onUpgrade`; if any step fails, the file stays on its old version with its data untouched.
4. **Newer file (10 or more):** refused with `StorageException` ("written by a newer version … nothing has been changed"). The file is not modified (tested: version and rows unchanged).
5. **On every open** (`onOpen`):
   - `PRAGMA foreign_keys = ON` (after creation and upgrades, as natively: an upgrade rebuilds tables, which SQLite cannot do while the rules are enforced);
   - the catalogue is copied into `sport_templates` (replace by key). **Difference from native:** the native app loaded the catalogue only when the database was created. Doing it on every open gives a native database GYM — Powerlifting and the corrected athletics presets. `sport_templates` is local configuration, never festival data, and templates not in the file are left alone.
6. Any `DatabaseException` while opening becomes `StorageException`; `bootstrap()` then shows `DatabaseFailureApp` with the details instead of the app.

## 3. Tables

21 tables: **16 shared** (synced, SYNC §1) + `sessions`, `sport_templates` (local only) + `sync_outbox`, `sync_rows`, `sync_state` (each device's own bookkeeping). "FK" = `REFERENCES`; cascades are noted.

### Shared tables

| Table | Columns (in order) | Keys and rules |
|---|---|---|
| `branches` | id, name, code, active | name UNIQUE NOCASE; code default '', active default 1 |
| `users` | id, name, email, salt, password_hash, role, active, branch_id, failed_logins, locked_until | email UNIQUE NOCASE; role CHECK FACULTY/CORE/ASOO_CORE/COACH/CAPTAIN; branch_id FK branches. **Local-only columns, never synced or modelled:** salt, password_hash, failed_logins, locked_until |
| `sports` | id, name, description, template_key | name UNIQUE NOCASE; template_key default 'custom' |
| `coach_sports` | user_id, sport_id | PK (user_id, sport_id); both FK **ON DELETE CASCADE** |
| `categories` | id, sport_id, name, type, min_size, max_size, deadline, format, pts_win, pts_draw, pts_loss, engine, rules | sport_id FK sports; type CHECK INDIVIDUAL/TEAM; format CHECK LEAGUE/KNOCKOUT; UNIQUE (sport_id, name NOCASE); engine default 'SCORE' (**no CHECK**: unknown values survive), rules = `name=value` lines |
| `registrations` | id, category_id, name, contact_name, contact_phone, members, status, created_at, branch_id, year, team_label, logo_path | category_id FK; status CHECK PENDING/APPROVED/REJECTED; UNIQUE (category_id, name NOCASE); branch_id FK branches; year default 0 |
| `matches` | id, category_id, team_a_id, team_b_id, match_date, match_time, venue, round, status, score_a, score_b, score_note, is_final, assigned_to, updated_at, updated_by, version, external_url, current_period, pen_a, pen_b | FKs to categories, registrations ×2, users ×2; status CHECK UPCOMING/LIVE/PAUSED/COMPLETED/POSTPONED; CHECK team_a_id <> team_b_id; **version** = optimistic lock |
| `match_periods` | id, match_id, number, side, score_a, score_b, wickets, balls, extras, tb_a, tb_b, pt_a, pt_b | match_id FK **CASCADE**; UNIQUE (match_id, number) |
| `match_events` | id, match_id, minute, side, type, player, created_by, created_at | match_id FK **CASCADE**; created_by FK users (native bug 3, §7) |
| `score_audit` | id, match_id, changed_by, changed_at, action, old_score, new_score, reason | match_id FK **CASCADE**; changed_by FK users |
| `event_rounds` | id, category_id, stage, heat_number, event_date, event_time, venue, status, is_final, assigned_to, updated_at, updated_by, version | stage CHECK HEAT/FINAL; status CHECK as matches; UNIQUE (category_id, stage, heat_number); **version** = optimistic lock |
| `event_entries` | id, round_id, registration_id, lane, time_ms, result_status, position, qualified, best_cm | round_id FK **CASCADE**; UNIQUE (round_id, registration_id) |
| `event_attempts` | id, entry_id, number, distance_cm, foul | entry_id FK **CASCADE**; UNIQUE (entry_id, number) |
| `event_audit` | id, round_id, changed_by, changed_at, action, detail, reason | round_id FK **CASCADE** |
| `settings` | name, value | PK name. Seeded: `core_can_finalise` = 1, `core_can_appoint_captains` = 1 |
| `admin_audit` | id, actor_id, actor_name, changed_at, action, detail | no FK on actor_id (the log outlives accounts) |

### Local tables

| Table | Columns | Notes |
|---|---|---|
| `sessions` | id, user_id, device, created_at, last_seen_at, revoked_at, revoked_reason | user_id FK **CASCADE**. Live while `revoked_at` IS NULL; idle for 7 days = EXPIRED |
| `sport_templates` | template_key, name, sort_order, json | PK template_key. 16 rows: the 15 native templates + `powerlifting` |
| `sync_outbox` | seq, table_name, row_key, deleted | seq AUTOINCREMENT; UNIQUE (table_name, row_key): one pending line per row |
| `sync_rows` | table_name, row_key, rev, complete | PK (table_name, row_key); complete default 1 (added in v9) |
| `sync_state` | name, value | capture, cursor, link, last_sync = 0; device = random in 1 … 2^53 − 1 |

## 4. Indexes

| Index | Definition | Why |
|---|---|---|
| `one_live_session_per_user` | UNIQUE `sessions (user_id) WHERE revoked_at IS NULL` | the database itself refuses a second live session |
| `one_active_cr_per_branch` | UNIQUE `users (branch_id) WHERE role = 'CAPTAIN' AND active = 1` | the database itself refuses a second active Branch CR. On an upgrade it is created only if the existing accounts already obey it (native behaviour) |

## 5. Sync capture triggers

- **48 triggers:** `sync_<table>_ins`, `_upd`, `_del` on each of the 16 shared tables (`SyncSchema.createTriggers`).
- Each writes `INSERT OR REPLACE INTO sync_outbox (table_name, row_key, deleted)`; the key is `id`, `name` for settings, `user_id|sport_id` for coach_sports.
- `users` fires on `UPDATE OF name, email, role, active, branch_id` only, so a wrong-password counter is never queued.
- **Idle until `sync_state.capture = 1`.** The sync engine (Phase 5) switches it on when this device uploads the festival or joins it, and off only inside its own transactions while it writes server rows. In this version there is no server yet, so on a phone it stays 0. Tested both ways, including that a cascade delete queues the removal of the child rows.
- **`sync_state` while sharing:** `link` 0 (none), 1 (uploading) or 2 (connected); `cursor` = the highest server revision applied; `last_sync` = epoch ms of the last complete exchange.
- **Device id:** `(abs(random()) % 9007199254740991) + 1`, below 2^53 so it is exact in Dart on every platform (SYNC §8 item 5). The native value had 63 bits; an existing native value is kept as it is.

## 6. Meanings that are not obvious from the column names

| Column | TIMED (race) | MEASURED (throw) | POWERLIFTING |
|---|---|---|---|
| `event_entries.lane` | lane | throwing order | lifting order |
| `event_entries.time_ms` | time in ms | — | **body weight at weigh-in, kg × 100** (null = not weighed in) |
| `event_entries.best_cm` | — | best valid throw, cm | **total of the three best lifts, kg × 100** |
| `event_attempts.number` | — | attempt 1 … attempts + extra | **1–3 squat, 4–6 bench press, 7–9 deadlift** |
| `event_attempts.distance_cm` | — | distance, cm (null for a foul) | **weight attempted, kg × 100, kept when failed** |
| `event_attempts.foul` | — | 1 = foul | **1 = failed lift** |

- Every weight and time is a whole number; nothing is stored or compared as floating point. The heaviest weight that can be entered is 999.99 kg (`EventStore.maxWeight`).
- `categories.rules` holds the Powerlifting division: `gender`, `body_weight_min_kg`, `body_weight_max_kg` (whole kg, 0 = no limit); a body weight W fits when min < W ≤ max.
- A Powerlifting competition is the category's single FINAL round; heats are refused.

## 7. How data is written

- **One transaction per operation** (`StoreContext.write`): re-read the acting user and their live session, check the permission (`AccessControl`), validate, write the rows and their history line. A failure anywhere writes nothing; database errors become `StorageException`.
- **Change notifications** (`DataChangeFeed`) are sent only after the transaction has committed.
- **Optimistic locking:** `matches.version` and `event_rounds.version`. A result change is saved only `WHERE version = expected` and raises the version by one; otherwise `ConflictException`, with nothing saved (tested for matches, races, throws and Powerlifting).
- **Foreign keys are enforced** after opening. Removing an account that history refers to (matches, score history, match events, rounds, round history) is refused with a sentence, never a constraint error (native bug 3 fixed).
- **Ranking is stored with the result:** positions, qualifiers and `best_cm` are recomputed inside the same transaction as the result change, so they always agree.

## 8. Version history and upgrades (`Schema.upgrade`)

Each step writes one `DATABASE_UPGRADE` line to `admin_audit` (steps 2–8; 8 → 9 only adds a column).

| Step | What changes | Data rule |
|---|---|---|
| 1 → 2 | users rebuilt (VIEWER removed); branches, settings, admin_audit created | Core and Asoo Core kept; a Viewer referred to by match history kept as a **deactivated Asoo Core**; other Viewers removed (counts logged) |
| 2 → 3 | registration branch, year, label, logo; lockout columns | existing registrations go under a deactivated **"Unassigned"** branch |
| 3 → 4 | sport_templates + catalogue; sports.template_key; categories.engine, rules | sports named like a template are linked; categories keep SCORE |
| 4 → 5 | matches rebuilt to allow PAUSED; match_periods, match_events; link, period, penalties | every match copied with its id; **row counts checked, a loss rolls back the whole upgrade** |
| 5 → 6 | event_rounds, event_entries, event_attempts, event_audit | nothing changed |
| 6 → 7 | users rebuilt to allow COACH; sessions, coach_sports; Branch CR index | every account kept (**count checked**); everyone logs in again |
| 7 → 8 | sync_outbox, sync_rows, sync_state, 48 triggers | nothing changed; capture off |
| 8 → 9 | `sync_rows.complete` | nothing changed |

Foreign keys are off during upgrades (switched on in `onOpen`), so table rebuilds keep their rows. The version-1 test data and the expected results are those of the native upgrade test.

## 9. Verified

| Check | Where | Result |
|---|---|---|
| New database: exact columns, types, defaults, NOT NULL, keys, CHECK lists, cascades, indexes, triggers and seed of every table | `test/data/database_test.dart` | pass |
| Upgrade from every older version (1, and 2–8 built with `toVersion`) keeps every row and ends with exactly the fresh schema | same | pass |
| A failing upgrade step rolls back; a newer database and a damaged catalogue are refused; a native 120 000-iteration password works | same | pass |
| On the Pixel 7a emulator: fresh install creates v9 (21 tables, 48 triggers, 16 templates, empty festival); a **native v1 file** is upgraded to v9 with all data kept; an existing v9 file reopens with **every shared row identical** and the missing Powerlifting template restored | TESTING.md, "Controlled native-database test" | pass |
