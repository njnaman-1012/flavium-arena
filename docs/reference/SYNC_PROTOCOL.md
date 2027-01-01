# FLAVIUM Arena: sync protocol (reference specification)

Source of truth: the native Android app at `A:\sem5\MAD` (commit `0df7c26`). Built read-only in Phase 1
from `firestore.rules`, `firestore.indexes.json`, `sync/*.java`, `cloud/*.java` and the emulator tests.

**Why this matters:** the Flutter client talks to the **same** production Firestore project and the
**same** security rules, which must not change. The rules encode this protocol (one counter step
per row, exact field sets, public copies). A Dart client that deviates is refused by the server.

---

## 1. Firestore data model

### 1.1 Paths

- `festivals/main`: meta document.
- `festivals/main/pub/{id}`: public rows, plus the reduced public copies of split tables.
- `festivals/main/priv/{id}`: private rows, plus the complete rows of split tables.
- `festivals/main/links/{firebaseUid}`: `{userId}` only. It maps a Firebase sign-in to a festival `users` row.
- `festivals/main/sessions/{firebaseUid}`: `{dev: int, name?: string}`.
  - `dev` is the device the account is signed in on.
  - `signIn` writes `{dev, name: device model}`. Upload writes `{dev}` only.

### 1.2 Meta document `festivals/main`

| Field | Type | Meaning |
|---|---|---|
| `owner` | int | Device id that claimed (uploaded) the festival |
| `ownerUid` | string | Firebase uid of the uploader |
| `ready` | bool | false while uploading, true once complete |
| `rev` | int | Global revision counter shared by all rows |
| `last` | string | Doc id (`t:k`) of the row this counter step was for |
| `lastPriv` | bool | true if `last` is in `priv` |

- Created by `claim()` as exactly `{owner, ownerUid, ready:false, rev:0}`.
- `last` and `lastPriv` appear with the first row write.

### 1.3 Row document

- The doc id is `t + ":" + k`.
- Rule `wellFormed` requires exactly 9 fields:
  - `t`: string, the table name.
  - `k`: string, the row key:
    - `id` for most tables;
    - `user_id|sport_id` for coach_sports;
    - `name` for settings.
  - `v`: map, the columns.
  - `rev`: int.
  - `del`: bool, the removal marker.
  - `br`: string, the branch, or `""`.
  - `sp`: string, the sport, or `""`.
  - `dev`: int, the writing device id.
  - `by`: string, the writer's uid. It must equal `request.auth.uid`.
- Rows are **never deleted**. A removal is written as `del:true, v:{}`.
- `v` holds **every** column of the local row except local-only columns.
  - Null columns are sent as explicit `null`.
  - Value types are string, 64-bit int or null only. There are no doubles and no bools.
- The key set and the value types must match exactly. The rules use `diff().affectedKeys()`, and
  `sameContentAs` compares whole maps with type-exact equality.

### 1.4 `v` keys per table (DB schema v9)

- **branches:** id, name, code, active
- **users:** id, name, email, role, active, branch_id.
  - Local-only and never sent: salt, password_hash, failed_logins, locked_until.
  - Rule `honestAccount`: exactly these keys; role in the 5 roles; active is 0 or 1.
- **sports:** id, name, description, template_key
- **coach_sports:** user_id, sport_id
- **categories:** id, sport_id, name, type, min_size, max_size, deadline, format, pts_win, pts_draw, pts_loss, engine, rules
- **registrations:** id, category_id, name, contact_name, contact_phone, members, status, created_at, branch_id, year, team_label, logo_path
- **matches:** id, category_id, team_a_id, team_b_id, match_date, match_time, venue, round, status, score_a, score_b, score_note, is_final, assigned_to, updated_at, updated_by, version, external_url, current_period, pen_a, pen_b
- **match_periods:** id, match_id, number, side, score_a, score_b, wickets, balls, extras, tb_a, tb_b, pt_a, pt_b
- **match_events:** id, match_id, minute, side, type, player, created_by, created_at
- **score_audit:** id, match_id, changed_by, changed_at, action, old_score, new_score, reason
- **event_rounds:** id, category_id, stage, heat_number, event_date, event_time, venue, status, is_final, assigned_to, updated_at, updated_by, version
- **event_entries:** id, round_id, registration_id, lane, time_ms, result_status, position, qualified, best_cm
- **event_attempts:** id, entry_id, number, distance_cm, foul
- **event_audit:** id, round_id, changed_by, changed_at, action, detail, reason
- **settings:** name, value (int). The names are `core_can_finalise` and `core_can_appoint_captains`.
- **admin_audit:** id, actor_id, actor_name, changed_at, action, detail

### 1.5 `br` and `sp`

- **`br`:** `v.branch_id` for registrations and users when it is non-null, otherwise `""`.
  Every other table uses `""`. Rule: `honestBranch`.
- **`sp`** comes from the parent chain (`SyncSchema.sportSql`):
  - categories: `sport_id`.
  - registrations, matches, event_rounds: the category's sport.
  - match_periods, match_events, score_audit: the match's category's sport.
  - event_entries, event_audit: the round's category's sport.
  - event_attempts: entry, then round, then category's sport.
  - every other table: `""`.
- Rule `sportOf` recomputes `sp` from the **parent's pub doc**, so the parent must already be
  committed before a child is written.
- A removal copies `br`/`sp` from the current server doc.

### 1.6 Public, private and split tables

- **Public** (pub only): branches, sports, categories, matches, match_periods, match_events,
  event_rounds, event_entries, event_attempts, settings.
- **Private** (priv only): score_audit, event_audit, admin_audit, coach_sports.
- **Split** (complete row in priv, reduced copy in pub, same `rev` and `dev`, same transaction):
  registrations, users.

The public copy (`PublicView.of`):
- A removal stays `del:true, v:{}`.
- registrations:
  - status ≠ APPROVED: a **hidden marker** `del:true, v:{}`.
  - otherwise: the full map with `contact_phone = ""`.
- users: the full map with `email = <k>@hidden.invalid`.
- Hidden copies get `br=""` and `sp=""`. Other copies keep `br`/`sp`. The copy keeps the complete row's `rev`.

Rule `publicCopyOk` enforces all of this.

---

## 2. Write protocol (`FirestoreRemoteStore.push` / `pushOnce`)

**One row per transaction.** A split pair counts as one row. `baseRev` is the revision the device
last saw for the row; 0 means new.

1. `id = t:k`. Public tables use `pub/{id}`; private and split tables use `priv/{id}`. `uid` is the scope uid, or `""`.
2. `tx.get(meta)` and `tx.get(primary)`.
3. If meta is missing, refuse with "There is no shared festival on the server yet." (Refused).
4. `currentRev` = primary `rev`, or 0. If `currentRev != baseRev`, return a **Conflict** carrying
   the server copy (complete). A missing doc gives a deletion change with rev 0. Nothing is written.
5. `rev = meta.rev + 1`. For a removal of an existing doc, copy its `br` and `sp`.
6. `tx.update(meta, {rev, last: id, lastPriv: !publicTable})`. For split tables, `lastPriv` is true.
7. `tx.set(primary, doc)`. This is a full overwrite, not a merge.
8. For split tables, also `tx.set(pub/{id}, PublicView doc)`. It is not read first: the rules use `getAfter`.

**Retries:**
- `REFUSED_ATTEMPTS = 3`. On a refusal, wait `150*attempt + random(0..250)` ms and retry from a fresh read.
- Reason: when two devices write at once, the second is checked against a counter the first
  already moved, and is **denied** (not retried by the SDK).
- Conflict and Unavailable are never retried at this level.

**Error mapping:**
- Every call times out after 25 s, which becomes Unavailable.
- PERMISSION_DENIED and UNAUTHENTICATED become Refused.
- Everything else becomes Unavailable, including FAILED_PRECONDITION (a missing index).

---

## 3. Read protocol

### 3.1 Queries per role

Every query is `where rev > since orderBy rev`. Query 0 is always `pub`.

| Scope | Extra queries |
|---|---|
| none / no role | (only `pub`) |
| FACULTY | `priv` (all) |
| CORE | `priv where t in [registrations, users, score_audit, event_audit, coach_sports]` |
| ASOO_CORE | `priv where t in [registrations, score_audit, event_audit, coach_sports]` |
| COACH | `priv where t in [coach_sports]`, and **one query per assigned sport**: `priv where t in [registrations, score_audit, event_audit] and sp == sportId` |
| CAPTAIN (Branch CR) | `priv where t == registrations and br == branchId` (only if a branch is set) |

A query wider than the rules allow is refused as a whole.

### 3.2 One-shot reads

- **`changesSince(rev)`:**
  - Runs each query with `Source.server` in sequence.
  - Docs from query 0 are `complete = false` for split tables; docs from the other queries are `complete = true`.
  - The results are concatenated and stably sorted by `rev`.
  - If one query fails, the whole call fails.
- **`get(t, k)`:** reads pub for public tables, priv otherwise, from the server; returns null if missing.
- **`toChange`:** missing strings become `""` and a missing `rev` becomes 0. A removal has empty values.
  `complete = complete || !isSplit(t)`.

### 3.3 Listeners

- One snapshot listener per query, each with its own `readWhole` flag (initially true).
- An error calls `onError` and that listener is dead.
- **If `metadata.isFromCache`, set `readWhole = true` and ignore the snapshot.**
- On the first server snapshot, or the first after an ignored replay, take **all** docs and set
  `readWhole = false`. Otherwise take `docChanges` except REMOVED.
- The sink is called only with a non-empty list.
- The client side handles events like this:
  - `onChanges` runs on the single worker: `applyRemote`, then `followAccount`.
  - `onError` sets `listenerProblem` and calls `relisten` after **30 s** (re-applies the scope and restarts all listeners).

### 3.4 Cursor and full reloads

- `cursor` = the highest `rev` among applied changes of known tables, including skipped ones.
  - `pull()` = `changesSince(cursor)`.
  - Listeners start at the cursor current when they start.
- `reloadAll()` = `changesSince(0)` + `applyRemote`. Nothing is removed or sent. It runs after sign-in and after a scope change.
- `replaceWithServerView()`:
  - Returns false unless the link is CONNECTED and the outbox is empty.
  - Otherwise `adoptRemote()`:
    1. `changesSince(0)` **first**.
    2. One DB transaction: capture=0; delete all shared tables (reverse order); delete local sessions, outbox and sync_rows; cursor=0.
    3. `applyRemote(all)`, then capture=1.

---

## 4. Local engine (`SyncEngine` / `SyncSchema`)

### 4.1 Bookkeeping

- `sync_outbox(seq INTEGER PK AUTOINCREMENT, table_name, row_key, deleted INT DEFAULT 0, UNIQUE(table_name,row_key))`
- `sync_rows(table_name, row_key, rev INT NOT NULL, complete INT DEFAULT 1, PK(table_name,row_key))`
- `sync_state(name PK, value INT)` with these values:
  - `capture=0`, `cursor=0`, `link=0`, `last_sync=0`;
  - `device = abs(random())+1`.
- Link states: NONE=0, UPLOADING=1, CONNECTED=2.

### 4.2 Shared tables and triggers

The shared tables, in parent-first order:

branches, users, sports, coach_sports, categories, registrations, matches, match_periods,
match_events, score_audit, event_rounds, event_entries, event_attempts, event_audit, settings,
admin_audit.

Not shared: `sessions`, `sport_templates`, `sync_*`.

Triggers:
- Every shared table gets AFTER INSERT/UPDATE/DELETE triggers `WHEN capture = 1`.
- Each runs `INSERT OR REPLACE INTO sync_outbox(table_name,row_key,deleted)`.
- The key is `id`, or the key columns joined with `'|'`.
- The users update trigger is `UPDATE OF name,email,role,active,branch_id` only.
- `INSERT OR REPLACE` gives a re-edited row a new `seq`.

### 4.3 Sending (`pushPending`)

**Order:**
1. Non-deleted lines before deleted lines.
2. Non-deleted in TABLES order; deleted in **reverse** order.
3. Then by `seq`.

**`pushOne(seq)`:**
1. Re-read the line. If it is gone, skip it (it was re-queued).
2. `local = readLocal` (no local-only columns; `br`/`sp` computed). A missing row means a deletion.
3. `baseRev = sync_rows.rev`, or 0.
4. **Deleted and `baseRev == 0`:**
   - If the server has nothing (or a removal), drop the line.
   - Otherwise take the server copy and post the notice "had already been saved for everyone".
5. **`baseRev > 0` and the row is not complete** (only the public copy is held):
   take the server copy and post a notice. **Never send it**, because that would erase the phone or email on the server.
6. **Push.** On success, `confirm`: `sync_rows(rev, complete=1)` and delete the line, in one transaction.
7. **Conflict:**
   - If `local.sameContentAs(server)`, it was a lost acknowledgement: confirm with the server rev.
   - Otherwise `dropQueuedDependents`, take the server copy, and post the notice "someone else changed it first".
8. **Refused:** `dropQueuedDependents`, take the server copy (null if unreadable, which **deletes the local row**), and post the notice "not allowed".
9. **Unavailable:** stop. Everything stays queued.

`dropQueuedDependents` walks `DEPENDENTS` recursively:
- matches → match_periods / match_events / score_audit (`match_id`);
- event_rounds → event_entries / event_audit (`round_id`);
- event_entries → event_attempts (`entry_id`).

### 4.4 `sync()`

- If not CONNECTED, return false.
- Otherwise `pull(); pushPending(); pull();`, then set `last_sync`.
- Only Unavailable is caught; it sets `lastError`. A Refused from a pull propagates.

### 4.5 Receiving (`applyRemote`)

Sort: non-deleted first (TABLES order), deleted in reverse order, then by `rev`. For each change:

1. Skip unknown tables. Otherwise `cursor = max(cursor, rev)`.
2. Look up `known = sync_rows.rev` and `knownComplete`.
3. If `rev < known`, skip.
4. **Split tables:** skip if the change is incomplete and the known row is complete. Also skip if
   `rev == known` and `complete == knownComplete`. A complete row with the same rev **does** replace a public copy.
5. **Other tables:** skip if `rev == known`.
6. **Echo confirmation:** if a local change is unsent, the incoming change is complete, and its
   content equals the local row, mark it confirmed (set `rev`, complete=1, delete the line). Do not overwrite.
7. **Unsent but different:** `dropQueuedDependents`, delete the line, and post the notice "Your unsent change ... was replaced by a newer version".
8. **`write(change)`:** a constraint error becomes a notice and the change is not applied.

After the loop, store the cursor and notify the changed tables.

### 4.6 `write`

1. Remember `received[t:k] = rev` (used by edit screens to detect changes made elsewhere).
2. Temporarily set capture=0.
3. **Removal:** delete by key.
4. **Otherwise:** build the values without local-only columns.
   - **UPDATE first, INSERT if 0 rows changed.** Never REPLACE, because it cascades.
   - For users, the insert adds `salt=""` and `password_hash=""`, so a server account cannot log in locally.
5. `setRev(rev, complete)`, also for removals. Re-creating the same key uses the removal's `rev` as `baseRev`.

### 4.7 Connect, upload and join

**`connect(replace)`** checks, in order:

| Condition | Result |
|---|---|
| Link is CONNECTED | CONNECTED |
| Link is UPLOADING | SETTING_UP |
| `!meta.ready` | NOT_SET_UP |
| Local festival data (sports, registrations, matches or users) and `!replace` | LOCAL_DATA_IN_THE_WAY |
| Otherwise | `beforeJoining` (backup, sign out, public scope), then `joinFestival`, then CONNECTED |

**Upload by the first Faculty (`uploadAsFestival`):**
1. Claim; this must be the owner and the festival must not be ready.
2. If the link is NONE, run `seedRemote`: queue every row and set capture=1. Then link = UPLOADING.
3. `pushPending`. Anything left pending is an error.
4. `markReady`, then link = CONNECTED.

It is resumable and never sends twice.

**Join (`joinFestival`):** requires link NONE and ready; then `adoptRemote`; then link = CONNECTED.

---

## 5. Connection lifecycle (`Cloud.java`)

**Set-up**
- The Firestore cache is **memory-only**, so nothing from an earlier session or a reset festival can come back.
- A single-thread worker runs all network and DB work.
- A network callback runs `onAvailable` → reset failures, `connectQuietly()`, `requestSync()`.

**Connecting**
- `connectQuietly()` tries at most once every 30 s.
- `onForeground()` (screen start): connect, and if connected: `applyScope`, `startListening`, `requestSync`.
- `onBackground()` (no screen left): cancel retries and stop the listeners.

**Syncing and retries**
- `requestSync()` runs after every successful local save. Repeated requests collapse into one.
- `scheduleRetry` waits 5, 10, 20, 40 s, then 60 s on repeat, while a screen is open.

**Session takeover**
- A listener on `sessions/{uid}` watches `dev`.
- If `dev` differs from this device, the account was taken over: log out locally, sign out, and
  show "You have been logged out because this account signed in on another device."

**Scope**
- `applyScope` takes role, branch and coach sports from the **local active** `users` row of the remembered user.
- `followAccount` runs after each batch. If role, branch or sports changed: re-scope, `reloadAll`, restart the listeners.

### `uploadFestival(faculty, password)` (one-time, Faculty)

1. Back up the local DB.
2. `createOrSignIn(email, pw)`: create the account; on a collision, sign in instead.
3. `claim`.
4. Write `links/{uid}={userId}` and `sessions/{uid}={dev}`.
5. `uploadAsFestival` (claim again, push all, `markReady`).
6. Start listening.

### `signIn(email, pw, expectedRole, takeOver)`

1. Firebase email/password sign-in. A failure gives "Wrong email or password."
2. Read `links/{uid}` from the server. Missing gives "This sign-in is not an account of the festival yet."
3. Read `pub/users:{userId}`. `v.role` must equal `expectedRole`. `active` is not checked here; the rules refuse an inactive account later.
4. Transaction on `sessions/{uid}`:
   - If another `dev` holds it and `takeOver` is false, throw SessionActive.
   - Otherwise set `{dev, name}`.
5. Scope = `{uid, role, branch from pub}`.
6. If `replace_at_login` is set, `replaceWithServerView`; otherwise `reloadAll`.
7. COACH: after the pull, set the sport ids and `reloadAll` again.
8. Remember the user, open a local `loginVerified` session, and start listening.
9. Any error: Firebase sign-out, public scope, rethrow.

### `signOut()`

1. Stop the listeners.
2. If signed in: `sync()` (errors swallowed), then delete `sessions/{uid}`.
3. Firebase sign-out and public scope.
4. `replaceWithServerView()`, which keeps only public data.
5. If that could not run because changes were pending, set `replace_at_login`.

### Account management

- **`createLogin(email, pw, userId)`:**
  - Uses a secondary FirebaseApp ("account-maker") to create the Auth user, so the admin stays signed in.
  - Before that, a sync must succeed.
  - Then the primary sign-in writes `links/{newUid}`.
- **`sendPasswordReset(email)`:** Firebase reset email.

---

## 6. Security rules summary (`firestore.rules`)

**Identity**
- `me()` = the **priv** `users` row found through `links/{auth.uid}.userId`.
- `active(u)` = `!u.del && u.v.active == 1`.
- `onMyDevice(d)` = `sessions/{uid}.dev == d.dev`.
- `uploading()` = the uploader uid while `ready == false`.

**Row checks** (`rowOk`):
- `wellFormed` and `nextRevision`: `getAfter(meta).rev == get(meta).rev + 1 == d.rev`.
- Then, depending on `del`:
  - removal: the doc exists, `v` is empty, and `br`/`sp` are unchanged;
  - otherwise: `honestKey`, `honestBranch`, `sp == sportOf(d)` and `honestAccount`.
- `historyKept`: audit lines are write-once. score_audit and event_audit may only be removed; admin_audit never changes.
- Finally `uploading() || mayWrite(d)`.

`mayWrite` requires an active user and `onMyDevice`, then dispatches by role:

| Role | Write check |
|---|---|
| FACULTY | Anything |
| CORE | `coreWrite` (see below) |
| COACH | `coachWrite` (see below) |
| ASOO_CORE | `asooWrite` (see below) |
| CAPTAIN | `crWrite` (see below) |

- **CORE (`coreWrite`):**
  - sports, categories and registrations: anything.
  - matches and rounds: results can be changed only when `core_can_finalise` = 1, or while not final.
  - audits: only their own `changed_by`.
  - users: only roles the Core may manage (ASOO_CORE, or CAPTAIN if the setting is on).
  - branches, settings and coach_sports: never.
- **COACH (`coachWrite`):** only tables whose `sp` is a sport they coach (checked through the coach_sports priv row). `sp` cannot change. A Coach may finalise.
- **ASOO_CORE (`asooWrite`):** assigned, non-final matches and rounds only, scoring columns only, plus periods, events, audits and attempts of those.
- **CAPTAIN (`crWrite`):** registrations of their own branch only:
  - create with status PENDING;
  - edit while not APPROVED (status goes back to PENDING);
  - remove while not APPROVED;
  - on an APPROVED row, change `logo_path` only.

**Document rules**
- **meta:**
  - Anyone may read.
  - Create: the exact initial shape.
  - Update: either a single counter step tied to the `last` row (via `getAfter`), or the owner marking ready.
  - Never deleted.
- **pub:**
  - Anyone may read.
  - Write: a public table row passing `rowOk`, or a split-table copy passing `publicCopyOk`.
  - Never deleted.
- **priv:**
  - Get: allowed while uploading; or, if the doc is missing, to any active organiser; or `mayReadPrivate`.
  - List: allowed when `mayReadPrivate` holds (the query constraints must prove it).
  - Write: `rowOk`. For split tables, `pubAfter(id).rev == d.rev` as well.
- **links:**
  - Read: your own link, or anyone if you are Faculty or Core.
  - Write: the `userId` key only; the uploader for its own link, or `linkAllowed` (Faculty, or Core for roles it may manage, and never its own link).
  - Delete: Faculty only.
- **sessions:**
  - Read and delete: your own uid only.
  - Write: your own uid, when you have a link or are the uploader; keys `dev` (int) and optional `name` (string).

**`mayReadPrivate`**
- FACULTY: everything.
- CORE: registrations, users, score_audit, event_audit, coach_sports.
- ASOO_CORE: registrations, score_audit, event_audit, coach_sports.
- COACH: coach_sports, plus registrations, score_audit and event_audit of the sports they coach.
- CAPTAIN: registrations of their own branch.

**Indexes:** three composite indexes on `priv`:
- (t, rev): used by the Core, Asoo Core and Coach `coach_sports` queries.
- (t, br, rev): used by the Branch CR query.
- (sp, t, rev): used by the Coach per-sport queries.

---

## 7. Behaviours the Dart client MUST copy

1. **One row per transaction.** Batching several rows into one transaction is denied.
2. **Retry a refusal** 3 times with 150·n + rand(250) ms, from a fresh read.
3. **Memory-only Firestore cache.** Skip `fromCache` snapshots, read the first server snapshot in full, and always use the server source.
4. **Parents first when sending and applying; removals children first.**
5. **Lost acknowledgements** are resolved by type-exact content equality.
6. **Pull before push.** A newer server row discards the unsent local change and its queued dependents, with a notice.
7. **A public copy never overwrites a complete row.** Never push a row you hold only as a public copy.
8. **Remember removal revisions** in `sync_rows`.
9. **Always send the full column set.** Never send or accept local-only users columns.
10. **`dev` must equal `sessions/{uid}.dev`, and `by` must equal the auth uid.**

## 8. Known issues in the native client (decide deliberately in Dart)

1. **Takeover can delete the new device's session.** After a takeover, the old device's signOut deletes
   `sessions/{uid}`, which now belongs to the new device. Fix in Dart: delete only if `dev` is our own (the rules allow reading it).
2. **Refused or conflicting rows the device cannot read are deleted locally.**
3. **`dropQueuedDependents` only sees children that still exist locally.**
4. **`sync()` does not catch Refused from a pull** (for example a deactivated account).
5. **Device id range.** It can exceed 2^53. Fine on Android/iOS 64-bit ints; a web build would break it. Keep it below 2^53 in Dart for safety.
6. **`signIn` checks only the public role, not `active`.**
7. **`createLogin` can orphan an Auth user** if the link write fails.
8. **One cursor is shared by several listeners.** Possible out-of-order advance.
9. **`adoptRemote` failing mid-apply can leave capture=0.**
10. **README mismatches:** it says 2 indexes (there are 3) and schema v8 (it is v9).
11. ~~Unverified: whether SQLite ON DELETE CASCADE fires the child capture triggers.~~ **Verified in the Flutter tests (2026-11-01): it does.** Removing an entrant queues the removal of its attempts too (`powerlifting_test` case 24, `sync_engine_test` "removing an event").

## 9. The Flutter implementation (Phase 5, 2026-11-01)

The protocol above is implemented in Dart **without changing it**: same tables, keys, document fields, revision arithmetic, ordering, conflict handling and notices. The server side is not part of Phase 5: the code talks to a `RemoteStore` / `LiveRemote` interface, tested against an in-memory server. The Firestore adapter is Phase 6.

### 9.1 Where each native piece went

| Native | Dart | Notes |
|---|---|---|
| `sync/SyncEngine.java` | `lib/sync/sync_engine.dart` | Line-by-line port: `connect`, `uploadAsFestival`, `joinFestival`, `sync`, `pushPending` / `pushOne`, `applyRemote` / `write`, `replaceWithServerView`, `reloadAll`, notices, `lastReceived`, `deviceId` |
| `sync/SyncSchema.java` | `lib/data/database/sync_schema.dart` | `TABLES`, `DEPENDENTS`, `keyColumns`, `isLocalOnly`, `sportSql`, the 48 triggers |
| `sync/Change.java`, `sync/RemoteStore.java` | `lib/sync/change.dart`, `remote_store.dart` | Phase 3 contracts; `LiveRemote` adds listeners, scope and the session record |
| `sync/PublicView.java` | `lib/sync/public_view.dart` | Identical rules |
| `sync/LocalBackup.java` | `lib/sync/local_backup.dart` | Copies the file inside an exclusive transaction |
| `FirestoreRemoteStore` document, queries, retry | `lib/sync/remote_protocol.dart` | `RowDocument` (the 9 fields, `wellFormed` check), `SyncScope.queries` (§3.1), `RefusalRetry` (§2, 3 attempts, 150·n + 0–249 ms) |
| `cloud/FirestoreRemoteStore.java` (Firestore calls) | `lib/sync/firestore/firestore_live_remote.dart` (Phase 6A) | §9.3 below, on `cloud_firestore` |
| `cloud/LocalServers.java` (emulator connection) | `lib/sync/firestore/emulator_firebase.dart` (Phase 6A) | Named app, `demo-flavium`, memory-only cache, `127.0.0.1` with `adb reverse` |
| `cloud/Cloud.java`, the parts without Firebase | `lib/sync/sync_coordinator.dart` | One worker; `requestSync` after every local save, merged; retries 5/10/20/40/60 s while in the foreground; network callback; 30 s connect throttle; listeners and their 30 s restart; `followAccount`; session takeover watch |
| `ConnectivityManager` callback | `lib/data/network/connectivity_network_monitor.dart` | `connectivity_plus` (Android and iOS) |
| Status line, `CloudActivity`, More value | `lib/sync/sync_status.dart` | The native texts (UI_SPEC: "MainActivity sync banner", "CloudActivity: Sync status", the More tab row) |

### 9.2 Deliberate differences from the native client

1. **Device id below 2^53** (§8 item 5). An existing native id is kept as it is.
2. **Capture always comes back on after adopting the server's data** (§8 item 9). The native client left it off if applying failed part-way. With capture on and the cursor at 0, the next exchange fetches whatever was not applied.
3. **A server copy that cannot be written no longer blocks the queue.** It cannot be written when this account may not read the row, so the row would be removed while other local rows still point at it. The native client threw the constraint error at every exchange, so nothing after it was ever sent. Dart gives that one line up, keeps the local row, and shows one notice: "…could not be undone on this device because other records depend on it. Check it with an organiser."
4. **"Your unsent change was replaced" is told only after the newer version was written.** Natively it was also told when writing then failed.
5. **Local saves and server changes are told apart.** The change feed reports both to the screens, but only local saves (`DataChangeFeed.localSaves`) start an exchange. Natively each screen called `requestSync` after a save.
6. **Native bug 5:**
   - `SyncCoordinator.releaseSession` deletes `sessions/{uid}` only while it still names this device (`SessionOwnership.mayDelete`). Tested against the test server.
   - The Firestore adapter (Phase 6) and the sign-out flow (Phase 7) still have to use it.

**Kept as native, on purpose:** §8 items 2, 3, 4 and 8.
- Item 2: rows the account cannot read are removed locally until a sign-in reloads them.
- Item 3: only children that still exist locally are dropped with their parent.
- Item 4: a refused read is not caught by `sync()`. The coordinator reports it on the status line.
- Item 8: one cursor is shared by all listeners.

Items 1, 6 and 7 belong to sign-in and sign-out, Phase 7.

### 9.3 What the Firestore adapter (Phase 6) must add

Implement `LiveRemote` on Firestore with exactly §2 and §3:
- **Writes:**
  - each write is one transaction: get meta and the primary document; a conflict returns the complete server copy; update meta `{rev, last, lastPriv}`; `set` the primary document; for split tables, also `set` the `pub` copy;
  - documents are built with `RowDocument.of` (dev = `sync_state.device`, by = the auth uid);
  - every write goes through `RefusalRetry.run`.
- **Reads:**
  - every read uses `Source.server`;
  - each `SyncScope.queries(since)` entry becomes `where rev > since orderBy rev`, with `whereIn t`, `whereEqualTo br/sp` where set;
  - query 0 is read as incomplete for split tables.
- **Listeners:** one per query; skip `isFromCache` snapshots; read the first server snapshot (and the first after a skipped replay) whole; then pass `docChanges` except REMOVED; never pass an empty list; an error ends the stream.
- **Timeouts and errors:**
  - a 25 s timeout becomes `RemoteUnavailable`;
  - PERMISSION_DENIED and UNAUTHENTICATED become `RemoteRefused`; everything else becomes `RemoteUnavailable`.
- **Cache:** the Firestore cache is memory-only.
- **Session record:** `watchSession`, `sessionDevice`, `deleteSession` on `sessions/{uid}`; `claim`, `markReady` and `dataset` on `festivals/main`.

The same suites must then run against the Firestore emulator with the real `firestore.rules`.

**Done in Phase 6A (2026-11-01):** `FirestoreLiveRemote` implements exactly the list above, with the native adapter's messages and outcomes:
- a write when `festivals/main` does not exist is refused ("There is no shared festival on the server yet.");
- unavailable / deadline exceeded: "No connection to the server.";
- `failed-precondition` (usually a missing index): "The server is not set up completely: …";
- anything else: "The server reported a problem: …".

ARCHITECTURE.md §20 describes it, and TESTING.md has the emulator results. Nothing in §1–§8 changed.

## 10. Local emulator testing

- Run from `flavium_arena/firebase` (a byte-identical copy of the native rules and indexes; never from `A:\sem5\MAD`, so the emulator's logs are not written there).
- Command: `firebase emulators:start --only firestore,auth --project demo-flavium`
- Ports: auth 9099, firestore 8080.
- Android: `adb reverse tcp:8080 tcp:8080` and `adb reverse tcp:9099 tcp:9099`, then use host `127.0.0.1`.
- Tests wipe the emulator with:
  - `DELETE http://127.0.0.1:8080/emulator/v1/projects/demo-flavium/databases/(default)/documents`
  - `DELETE http://127.0.0.1:9099/emulator/v1/projects/demo-flavium/accounts`
  - both with the header `Authorization: Bearer owner`.
