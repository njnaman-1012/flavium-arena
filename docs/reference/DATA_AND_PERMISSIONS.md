# FLAVIUM Arena: data model, roles and permissions (reference)

Source of truth: `A:\sem5\MAD` (commit `0df7c26`).
- Code: `data/*.java`, `auth/AccessControl.java`, `model/*.java`, `util/PasswordUtil.java`.
- Tests that pin the behaviour: `AccessControlTest`, `BranchRulesTest`, `PasswordUtilTest`, `SessionInstrumentedTest`, `LoginInstrumentedTest`, `RegistrationRulesInstrumentedTest`, `CoachInstrumentedTest`, `BranchManagementInstrumentedTest`, `DatabaseUpgradeInstrumentedTest`.
- The single best specification is the debug `PermissionSelfTest.java`, with about 100 allow/deny checks.

## 1. SQLite schema (`flavium_arena.db`, version 9)

**Conventions**
- Ids are TEXT UUIDs. Dates are `yyyy-MM-dd`, times `HH:mm`, timestamps epoch milliseconds.
- Foreign keys are switched on in `onOpen`.
- A new install creates every table (base tables plus each `addVersionN` step), with no festival data.

| Table | Columns and constraints |
|---|---|
| branches | id PK, name UNIQUE NOCASE, code DEFAULT '', active DEFAULT 1 |
| users | id PK, name, email UNIQUE NOCASE, salt, password_hash, role CHECK(FACULTY,CORE,ASOO_CORE,COACH,CAPTAIN), active DEFAULT 1, branch_id→branches, failed_logins DEFAULT 0, locked_until DEFAULT 0. Partial unique index `one_active_cr_per_branch(branch_id) WHERE role='CAPTAIN' AND active=1` |
| sports | id PK, name UNIQUE NOCASE, description DEFAULT '', template_key DEFAULT 'custom' |
| categories | id PK, sport_id→sports, name NOCASE, type CHECK(INDIVIDUAL,TEAM), min_size, max_size, deadline DEFAULT '', format CHECK(LEAGUE,KNOCKOUT), pts_win, pts_draw, pts_loss, UNIQUE(sport_id,name), engine DEFAULT 'SCORE' (SCORE/SETS/CRICKET/RESULT/TIMED/MEASURED), rules TEXT DEFAULT '' |
| registrations | id PK, category_id→categories, name NOCASE, contact_name, contact_phone, members (all DEFAULT ''), status CHECK(PENDING,APPROVED,REJECTED), created_at, UNIQUE(category_id,name), branch_id→branches, year DEFAULT 0, team_label DEFAULT '', logo_path DEFAULT '' |
| matches | id PK, category_id, team_a_id/team_b_id→registrations, match_date, match_time DEFAULT '', venue DEFAULT '', round, status CHECK(UPCOMING,LIVE,PAUSED,COMPLETED,POSTPONED), score_a/score_b nullable, score_note DEFAULT '', is_final DEFAULT 0, assigned_to→users, updated_at, updated_by→users, version DEFAULT 1, CHECK(team_a_id<>team_b_id), external_url DEFAULT '', current_period DEFAULT 0, pen_a, pen_b |
| score_audit | id PK, match_id→matches ON DELETE CASCADE, changed_by→users, changed_at, action (SCORE_UPDATE, FINALISED, CORRECTION, STATUS, REOPENED), old_score, new_score, reason |
| settings | name PK, value INTEGER. Seeded: `core_can_finalise=1`, `core_can_appoint_captains=1` |
| admin_audit | id PK, actor_id (no FK), actor_name, changed_at, action, detail |
| sport_templates | template_key PK, name, sort_order, json (loaded from `assets/sport_templates.json`) |
| match_periods | id PK, match_id CASCADE, number, side DEFAULT '', score_a, score_b, wickets, balls, extras, tb_a, tb_b, pt_a, pt_b (DEFAULT 0), UNIQUE(match_id,number) |
| match_events | id PK, match_id CASCADE, minute DEFAULT 0, side, type, player DEFAULT '', created_by→users, created_at |
| event_rounds | id PK, category_id, stage CHECK(HEAT,FINAL), heat_number DEFAULT 0, event_date, event_time, venue, status (5 values), is_final, assigned_to, updated_at, updated_by, version, UNIQUE(category_id,stage,heat_number) |
| event_entries | id PK, round_id CASCADE, registration_id, lane DEFAULT 0, time_ms, result_status DEFAULT '' (''/DQ/DNS/DNF), position, qualified DEFAULT 0, best_cm, UNIQUE(round_id,registration_id) |
| event_attempts | id PK, entry_id CASCADE, number, distance_cm, foul DEFAULT 0, UNIQUE(entry_id,number) |
| event_audit | id PK, round_id CASCADE, changed_by, changed_at, action, detail, reason |
| sessions | id PK, user_id CASCADE, device, created_at, last_seen_at, revoked_at (NULL = live), revoked_reason. Partial unique index `one_live_session_per_user` |
| coach_sports | user_id CASCADE, sport_id CASCADE, PK(user_id,sport_id) |
| sync_outbox / sync_rows / sync_state | See SYNC_PROTOCOL.md |

**Flutter addition, GYM — Powerlifting (no schema change):**
- Categories with `engine = 'POWERLIFTING'` give three existing columns a Powerlifting meaning:
  - `event_entries.time_ms` = body weight at weigh-in, kg × 100;
  - `event_entries.best_cm` = total, kg × 100;
  - `event_attempts.number` 1–9 = squat / bench press / deadlift attempts 1–3, with `distance_cm` = weight in kg × 100 and `foul = 1` = failed.
- Details in SCORING_AND_RULES §7a and ARCHITECTURE §10.

**Local-only data** (never synced):
- Tables: `sessions`, `sport_templates`, `sync_*`.
- Columns: `users.salt`, `password_hash`, `failed_logins`, `locked_until`.

**Upgrade path v1→v9**
- Each step runs inside one transaction and writes an admin_audit `DATABASE_UPGRADE` row.
- v2 adds branches, rebuilds users (Viewer role removed), and adds settings and admin_audit.
- v3 adds registration branch, year and labels, plus lockout columns. It creates an inactive "Unassigned" branch for old registrations.
- v4 adds templates and category engine/rules.
- v5 rebuilds matches (PAUSED), and adds periods and events.
- v6 adds the event tables.
- v7 rebuilds users (COACH), and adds sessions, coach_sports and the CR index.
- v8 adds the sync bookkeeping.
- v9 adds `sync_rows.complete`.

The Flutter app starts at schema 9. See the decision in MIGRATION_CHECKLIST.md.

## 2. Identity and roles

- **Roles:** FACULTY, CORE, COACH, ASOO_CORE, CAPTAIN.
  - Labels: Faculty, Core, Coach, Asoo Core, Branch CR. The public is "Public visitor".
- **`trusted(actor)`:** the screen's User object is never trusted.
  - If `sessionId` is not a live session of `actor.id`, the actor is the public.
  - Otherwise the user is re-read from the DB.
- **`roleOf`** returns null for a null, inactive or invalid user. A deactivated account is the public.
- **Coach scope:** for sport-scoped calls the repository resolves the real sport from the DB and sets `sportAdmin`.
  - `managesHere = isAdmin || (isCoach && sportAdmin)`.
  - Sports, accounts, branches and settings never accept a Coach.

## 3. Permission matrix (mutating calls)

Legend:
- **Coach** = a Coach inside one of their sports; outside them, N everywhere.
- **Asoo(assigned)** = `assigned_to == me && !is_final`.

| Method | Public | Faculty | Core | Coach | Asoo Core | Branch CR |
|---|---|---|---|---|---|---|
| changeOwnPassword | N | Y | Y | Y | Y | Y |
| createUser FACULTY/CORE/COACH | N | Y | N | N | N | N |
| createUser ASOO_CORE | N | Y | Y | N | N | N |
| createUser CAPTAIN | N | Y | Y if `core_can_appoint_captains` | N | N | N |
| updateUser | N | Y | needs authority over the old AND new role | N | N | N |
| resetPassword / setUserActive / deleteUser | N | Y | authority over the target's role | N | N | N |
| setCoachSports | N | Y | N | N | N | N |
| saveBranch / setBranchActive | N | Y | N | N | N | N |
| setFlag | N | Y | N | N | N | N |
| addSportFromTemplate / saveSport / deleteSport | N | Y | Y | N | N | N |
| saveCategory / deleteCategory | N | Y | Y | Y | N | N |
| change category rules after matches started | N | Y (audited RULES_CHANGED) | refused | refused | N | N |
| saveRegistration new | N | Y any branch | Y any branch | Y any branch | N | own branch |
| saveRegistration edit | N | Y | Y | Y | N | own branch, not APPROVED, new branch also own |
| setRegistrationLogo | N | Y | Y | Y | N | own branch, any status |
| setRegistrationStatus | N | Y | Y | Y | N | N |
| deleteRegistration | N | Y | Y | Y | N | own branch, not APPROVED |
| saveFixture / deleteFixture | N | Y | Y | Y | N | N |
| setMatchStatus / updateScore | N | Y | Y | Y | Asoo(assigned) | N |
| saveSetScore / scoreTennisPoint / saveInnings / addEvent / deleteEvent | N | Y | Y | Y | Asoo(assigned), and LIVE/COMPLETED, not final | N |
| finaliseMatch / reopenMatch / correctFinalResult | N | Y | Y if `core_can_finalise` | Y (flag does not apply) | N | N |
| saveRound / deleteRound / addEntry / removeEntry / createFinalFromHeats | N | Y | Y | Y | N | N |
| setRoundStatus / saveTimedResult / saveAttempt / setEntryStatus | N | Y | Y | Y | Asoo(assigned) | N |
| finaliseRound / reopenRound | N | Y | Y if `core_can_finalise` | Y | N | N |

**Account guards**
- You cannot change your own role, deactivate yourself or remove yourself.
- At least one active Faculty must always exist.
- A user with non-final assigned matches or rounds cannot change role or be deactivated.
- A user referenced in match or round history cannot be removed ("Deactivate it instead").

**Read restrictions**

| Read | Who |
|---|---|
| getUsers | Faculty: all. Core: self, plus ASOO_CORE, plus CAPTAIN if the setting is on (never Faculty, Core or Coach). Others: N |
| getAsooCores | Faculty, Core, any Coach |
| getAdminAudit | Faculty only (newest 200) |
| getStats (dashboard) | Faculty, Core |
| getScoreAudit / getRoundAudit | Faculty, Core, Asoo Core (any match), Coach of the sport |
| Registrations | Full row (phone, pending, rejected) for Faculty, Core, Asoo Core, the Coach of the sport and the CR of that branch. Everyone else sees APPROVED rows with the phone blanked; a hidden row is null |
| Everything else | Branches (incl. inactive), flags, sports, templates, categories, matches, periods, events, rounds, entries, standings, medals, getUser, hasFaculty |

## 4. Settings (`AppSettings`)

| Key | Default | Meaning |
|---|---|---|
| core_can_finalise | 1 | Core may finalise, reopen and correct match results, and make rounds official or reopen them |
| core_can_appoint_captains | 1 | Core may create, edit, reset, deactivate, remove and see CAPTAIN accounts |

- An unknown key reads as false.
- `setFlag` is Faculty only and audited `SETTING_CHANGED`.

## 5. Accounts

**`createUser`**
- Checks run in this order: role valid ("Choose a valid role."), permission, `checkBranchForRole`, then `insertUser`.
- `checkBranchForRole`:
  - CAPTAIN needs an active branch with no other active CR.
  - Every other role gets branch null.
- `insertUser`:
  - Name required.
  - Email contains "@" and no spaces, and is unique case-insensitively.
  - Password passes the rules.

**First Faculty**
- The email must equal the configured `faculty_email` (release: `<faculty email>`).
- Allowed only while no Faculty exists, active or inactive.
- Audited `FIRST_FACULTY_CREATED`, then a session is opened.

**Passwords**
- Salt: 16 random bytes as lowercase hex; PBKDF2 uses the hex string's UTF-8 bytes.
- Hash: PBKDF2-HMAC-SHA256 (fallback SHA1), 120000 iterations, 256 bits.
- Stored as `pbkdf2$sha256$120000$<hex>`. Comparison is constant-time.
- Legacy hashes (no `pbkdf2$` prefix) are SHA-256(salt+password) and are re-hashed on the next successful login.
- Rules: at least 8 characters, at least one letter and one digit.

**Login order**
1. Role valid.
2. Email lookup. Not found: "Wrong email or password."
3. Locked (`locked_until > now`): "Too many wrong passwords. This account is locked for about N more minute(s)."
4. Wrong password: `failed_logins++`. At 5 failures, reset the counter and lock for 5 minutes.
5. Right password: reset the counters.
6. Inactive: "This account has been deactivated. Contact the Faculty in charge."
7. Wrong role: "This account is not registered as <Role>. Go back and choose the role you were given."

**Sessions**
- One live session per account (code check plus unique index).
- Idle expiry is 7 days. `resumeSession` refreshes `last_seen` and ends sessions of deactivated users.
- Taking over ends the old session as TAKEN_OVER.
- End reasons: TAKEN_OVER, EXPIRED, LOGGED_OUT, ACCOUNT_DEACTIVATED, PASSWORD_RESET. Each has its own user message.

**Deactivate, update, remove, reset, change password**
- **Deactivate / reactivate:**
  - Deactivating ends the user's sessions.
  - Reactivating re-checks the CR branch rules.
- **Update:**
  - Re-checks the last Faculty and open matches when the role changes.
  - Removes coach_sports when the role is no longer COACH.
- **Remove:** blocked by any history reference.
- **Reset password:** ends the user's sessions (online mode sends a Firebase reset email instead).
- **Change own password:** the current password is required and the new one must differ.

**Coach sports:** Faculty only. The target must be a COACH. The list is replaced and audited `COACH_SPORTS`.

## 6. Branches

**Saving (Faculty only)**
- Name: required, unique case-insensitively.
- Code: trimmed, upper-cased, 1–8 characters.
- Renaming a branch rebuilds all TEAM registration names (`teamName(branch, year, label)`).

**Removing and restoring**
- Remove = `setBranchActive(false)`. It is refused while the branch has an active CR. Restore = `setBranchActive(true)`. There is no hard delete.

**An inactive branch:**
- Keeps its registrations, fixtures and history.
- Takes no new registrations and no moves into it.
- Gets no new CR.
- Is left out of the medal table (its wins still show in the medal list).
- Is listed only to Faculty.

**"Unassigned" branch:** created only by the v3 upgrade.

## 7. Registrations

Checks run in this order:
1. Sport scope.
2. The record exists (edit).
3. `canEditRegistration`.
4. `canRegisterForBranch`.
5. The category is fixed on edit.
6. The branch exists, and is active if new or changed.
7. Year is 1–4.
8. Name:
   - TEAM: `teamName(...)`, e.g. "Computer Engineering — Year 3 (Team B)".
   - INDIVIDUAL: typed, required.
9. Members (TEAM):
   - Split on newline or comma, trimmed.
   - Case-insensitive duplicates refused.
   - Count within [min, max].
10. Duplicate name in the category (case-insensitive, rejected entries included).
11. Deadline (new only): `today > deadline` is refused; the deadline day is allowed.
12. Teams per branch per year (`teams_per_branch`, default 1). An extra team needs a label.
13. Capacity (`max_entries`, 0 = unlimited).
14. A new registration is always PENDING. A CR editing a REJECTED entry sets it back to PENDING.

Other registration rules:
- Status change: any to any, but an entry used in fixtures must stay APPROVED.
- Delete: refused if used in fixtures or event entries.
- Logo: the only change a CR can make after approval.

## 8. Repository surface (grouped)

- **Users and sessions:** login (two forms), loginVerified, resumeSession, getSessionEndReason, logout, getUser, changeOwnPassword, hasFaculty, createFirstFaculty, getUsers, getAsooCores, createUser, updateUser, resetPassword, setUserActive, setCoachSports, deleteUser.
- **Branches, settings, log:** getBranches, getBranch, saveBranch, setBranchActive, getFlag, setFlag, getAdminAudit.
- **Sports and catalogue:** getSports, getSport, getTemplates, getTemplate, addSportFromTemplate, saveSport, deleteSport.
- **Categories:** getCategories, getCategory, saveCategory, deleteCategory.
- **Registrations:** getRegistrations, getRegistrationsOfBranch, getRegistration, setRegistrationLogo, saveRegistration, setRegistrationStatus, deleteRegistration.
- **Fixtures and scores:** getMatches, getMatchesOfBranch, getMatch, saveFixture, deleteFixture, updateScore (×2), setMatchStatus, getPeriods, saveSetScore, scoreTennisPoint, saveInnings, getEvents, addEvent, deleteEvent, finaliseMatch, reopenMatch, correctFinalResult, getScoreAudit.
- **Heats and finals:** getRounds, getRound, saveRound, deleteRound, getEntries, addEntry, removeEntry, setRoundStatus, saveTimedResult, saveAttempt, setEntryStatus, finaliseRound, reopenRound, getRoundAudit, createFinalFromHeats.
- **Standings:** getStandings, getMedals, getMedalTable, getStats.

## 9. Exceptions

- **PermissionDenied:** "Permission denied: A <Role> / A public visitor is not allowed to <action>." Also: locked, inactive, wrong role, and first-Faculty refusals.
- **Validation:** every input or business-rule failure.
- **Conflict:** optimistic `version` check on matches and rounds (every score, status or result write; fixture and round edits).
- **SessionActive:** a live session exists and `takeOver` is false.

## 10. Admin audit actions

DATABASE_UPGRADE, FIRST_FACULTY_CREATED, ACCOUNT_CREATED, ACCOUNT_UPDATED, PASSWORD_RESET,
PASSWORD_CHANGED, ACCOUNT_DEACTIVATED, ACCOUNT_REACTIVATED, ACCOUNT_REMOVED, COACH_SPORTS,
SETTING_CHANGED, BRANCH_ADDED, BRANCH_EDITED, BRANCH_DEACTIVATED, BRANCH_REACTIVATED, RULES_CHANGED.

Score and result changes go to `score_audit` / `event_audit` instead.

## 11. Native quirks (decide deliberately in Dart)

1. **A category can move to another sport locally.** The rules forbid this for a Coach. In Dart, keep the sport fixed on edit.
2. **A stray RULES_CHANGED audit row** is written even when the save fails afterwards. In Dart, write it inside the transaction.
3. **`deleteUser` ignores `match_events.created_by`**, which can cause a raw constraint error. Check it in Dart.
4. **Official results can be deleted:** deleteFixture and deleteRound do not check `is_final`.
5. **A final fixture's date, venue and assignee can still be edited.**
6. **`setMatchStatus` has no state machine.** A scored match can go back to UPCOMING.
7. **A Coach can finalise whatever the `core_can_finalise` setting says.**
8. **An Asoo Core reads all private registration data and all score history.**
9. **Lockout reveals whether an email exists**, and a correct password resets the counters even for inactive accounts.
10. **Medals of removed branches** appear in the medal list but not in the medal table.
11. **Password hash compatibility:** the salt is the hex string's bytes. Verify with a known test vector if old hashes ever matter.
12. **Deadline uses the device's local date** with a string comparison.

**Proposal (awaiting owner approval):**
- Items 1–3 are clear bugs and would be fixed in Dart. The server rules already behave that way.
- Items 4–12 are existing behaviour, kept exactly unless the owner decides otherwise.
