# FLAVIUM Arena: sports, scoring and result rules (reference)

Source of truth: `A:\sem5\MAD` (commit `0df7c26`).
- Code: `scoring/*.java`, `model/*.java`, `data/{TemplateStore,TemplateRules,CategoryRules,CategoryStore,MatchStore,EventStore}.java`, `export/*`.
- Catalogue: `app/src/main/assets/sport_templates.json`.
- Tests:
  - Unit: LiveScoreTest, SetScoringTest, RulesTest, StandingsCalculatorTest, MedalsTest, EventRankingTest, EventSummaryTest, MatchSummaryTest, LiveLinkTest, CsvTest.
  - Instrumented: ScoringInstrumentedTest, RoundsInstrumentedTest, MedalsInstrumentedTest, SportCatalogueInstrumentedTest.

## 1. Templates

### 1.1 Model

**Template:** `key`, `name`, `description`, `picture`, `engine`, `source`, `fields`, `presets[]`.
- Engines: SCORE, SETS, CRICKET, RESULT, TIMED, MEASURED.

**Field types:** number (min/max), choice, toggle ("yes"/"no"), text, fixed.
- A fixed field is stored but never shown or validated.
- `isShownFor`: a field is shown only if its `showIfKey` value is in `showIfValues` and its parent field is shown too.
- Every template gets two extra fields: `teams_per_branch` (1–10, default 1) and `max_entries` (0–500, default 0 = unlimited).

**RuleSet** (stored in `categories.rules`):
- Text lines of the form `key=value`. Newlines in values become spaces, and values are trimmed.
- `isYes` is true only for exactly "yes".
- `isIndividual`: `participation` is "Individual" or "Singles".
- `isKnockout`: `format` contains "knockout". Swiss and Round-robin count as LEAGUE.

**Derived category columns** (`CategoryRules.applyTo`):
- `type` from participation.
- `min_size` / `max_size` from `team_min` / `team_max` (individuals: 1/1).
- `format`.
- `pts_win`, `pts_draw`, `pts_loss` (default 0).
- `engine = engineFor(rules)`: the rules' `engine` value, otherwise the template's; an unknown value becomes SCORE.

### 1.2 Saving a category

- Template validation, then a check that `sets_best_of` is odd for SETS.
- Name: required and unique per sport. Deadline: empty or a valid `yyyy-MM-dd`. Points: ≥ 0.
- **Rules lock:** once any match is not UPCOMING (or has a score), or any round is not UPCOMING, only Faculty may change the rules. That change is audited RULES_CHANGED.
- **Delete:** refused while the category has matches, rounds or registrations.

**Native bug: athletics throws lose their engine.**
- The Discus Throw and Shot Put presets set `engine=MEASURED`.
- The form only reads template fields, and only the custom template has an `engine` field, so a category saved from the UI ends up TIMED.
- Fix in Dart: keep the preset's engine, or derive MEASURED from `event_kind=Throw`. Owner to confirm.

### 1.3 Catalogue (15 templates)

**Shared by all templates**
- `medals` choice: "Gold, Silver and Bronze" (default), "Gold and Silver", "Gold only", "No medals".
- `team_min` / `team_max` are shown only for Team, Doubles and Relay.
- `pts_*` are shown only for League, Round-robin and Swiss formats.

| Key | Name | Engine | Key defaults | Presets |
|---|---|---|---|---|
| cricket | Cricket | CRICKET | team 11/11, overs 10, innings_per_side 1, max_overs_per_bowler 2, tie_rule Super over, League, pts 2/1/0, pts_no_result 1 | Men's T10, Men's T20, Women's T10 |
| badminton | Badminton | SETS | Singles/Doubles, unit Game, best of 3, to 21, win by 2, cap 30, Knockout, pts 2/–/0 | M/W Singles, M/W/Mixed Doubles |
| table_tennis | Table Tennis | SETS | best of 5, to 11, by 2, cap 0, Knockout | same 5 |
| squash | Squash | SETS | best of 5, to 11, by 2, Knockout | M/W Singles |
| lawn_tennis | Lawn Tennis | SETS | unit Set, best of 3, 6 games, by 2, tie-break yes at 6 (to 7), deciding set: Normal or Match tie-break to 10, scoring Deuce or No-ad (**point by point**), Knockout | same 5 |
| volleyball | Volleyball | SETS | team 6–12, best of 5, to 25, by 2, deciding to 15, League, 3/1/0 | Men's, Women's, Short format (bo3 to 15) |
| football | Football | SCORE | team 7–10, format 7-a-side, Half × 2, 20 min, allow_draw yes, extra_time / penalty_shootout (shown when no draw), track_events yes, League 3/1/0 | Men's 7/5/11-a-side, Women's 7-a-side |
| basketball | Basketball | SCORE | team 5–12, Quarter × 4, 10 min, allow_draw no, overtime yes, foul_limit 5, League 2/–/1 | Men's, Women's, 3x3 |
| tug_of_war | Tug of War | SETS | team 8–10, unit Pull, best of 3, fixed target 1 / by 1, Knockout | Men's, Women's, Mixed |
| pool_8_ball | 8-Ball Pool | SETS | unit Frame, best of 5, fixed target 1, Knockout | M/W Singles, Doubles |
| carrom | Carrom | SETS | unit Game, best of 3, to 25, by 1, max_boards 8, Knockout | M/W Singles, Doubles |
| chess | Chess | RESULT | Individual/Team (4–5 boards), Rapid/Blitz/Classical, Swiss / Round-robin / Knockout, 2/1/0, rounds 5 | Open Rapid, Open Blitz, Women's Rapid |
| athletics | Athletics | TIMED | event_kind Track race / Relay race / Throw, distance, lanes 8, heats yes, qualify_per_heat 2, fastest_losers 2. Throw: attempts 3, finalists 8, extra_attempts 3. tie_break Shared / Second-best / Run-off. No format or points | 100/200/400/800/1500 m, 4×100, 4×400, **Discus Throw, Shot Put (MEASURED)**, Other distance |
| swimming | Swimming | TIMED | Swimming race/relay, stroke, distance, lanes 8, heats yes, qualify 2, fastest losers 2, allow_dq | 50/100 Free, 50 Back/Breast/Fly, 4×50 Free Relay |
| custom | Custom sport | (choice) | `engine` choice of all 6, plus the matching fields | none |

**Fields that are informational only** (no code reads them):
- Cricket: pts_no_result, tie_rule, max_overs_per_bowler, substitutes.
- Football and basketball: extra_time*, penalty_shootout, substitutions*, foul_limit, team_format, period_minutes.
- Tug of war: weight_limit_kg, disqualification.
- Pool and carrom: break_rule, foul_rule, max_boards.
- Chess: time_control, clock_minutes, increment_seconds, rounds, tie_break.
- Athletics and swimming: implement, unit, stroke, ranking, allow_dq, distance_m, and the "Run-off" value.

**Sports in the hand-off list:**
- All 13 are present as templates.
- **Lawn Tennis is its own SETS sport, not an athletics event.** Athletics covers races, relays, discus and shot put.

## 2. Engines

**Common to all two-sided engines**
- `score_a` and `score_b` are nullable.
- `winnerSide`: by score; if level and both penalties are present and unequal, by penalties; otherwise 0.

### SCORE (football, basketball, custom)

**`updateScore`**
- Requires `canUpdateScore`, a non-final match and the SCORE or RESULT engine.
- Both scores or neither. COMPLETED requires a score. No negatives.
- A score is refused with UPCOMING or POSTPONED status.
- `current_period` is 0..periods+2. Penalties: both or neither, ≥ 0, only when the score is level.
- **Native gap:** `updateScore` does not require LIVE (PAUSED and COMPLETED are accepted). The UI enables +/− only while LIVE.

**Winner rules**
- No draw check on COMPLETED.
- At finalise and correction, a draw is forbidden for KNOCKOUT or `allow_draw=no` unless the penalties decide it: "This match needs a winner…".

### RESULT (chess)

- Only 1-0, 0-1 or 1-1. The UI saves straight as COMPLETED.
- The summary reads "No result yet", "Draw" or "<X> won".
- **Native gap:** a drawn knockout chess match cannot be finalised (there is no penalty input).

### SETS

**Storage**
- One `match_periods` row per set: `score_a`/`score_b`, tie-break `tb_*`, points in the game in play `pt_*` (tennis).
- The match `score_a`/`score_b` = **sets won**.

**`SetRules`**
- unit, bestOf, target, winBy, cap, decidingTarget.
- tiebreak, tiebreakAt (default = target), tiebreakPoints (default 7).
- decidingMatchTiebreak (deciding set "Match tie-break to 10").
- pointByPoint (the `point_scoring` key exists), noAd.

**Derived values**
- `setsToWin = bestOf/2+1`.
- Deciding set = number `bestOf` (when bestOf > 1).
- `targetOf`: 10 for a deciding match tie-break; else `decidingTarget` if > 0 for the deciding set; else `target`.
- `winByOf`: 2 for a match tie-break.
- `capOf`: 0 for a match tie-break; otherwise `cap` if `cap ≥ target`.

**When a set is finished**
- `high ≥ target && high−low ≥ winBy`, or
- `cap > 0 && high ≥ cap`, or
- a tie-break score (tiebreakAt+1)–tiebreakAt (7–6).

**Impossible scores**
- Negative scores; above the cap; 8–6 in a tie-break set.
- A score that would already have been won earlier (e.g. 17–14 or 18–3 in a set to 15).
- A level score that counts as finished.

**`evaluate`** checks every set in order:
- These are errors: a set after the match is decided; more sets than bestOf; an unfinished set that is not the last one.
- `currentSet` = the unfinished last set, otherwise the next number; 0 once the match is decided.

**Tennis inside a game**
- Game: 4 points and lead by 2 (no-ad: lead by 1).
- Labels: 0/15/30/40, Deuce, Advantage A/B.
- Tie-break: reach the target and lead by 2.

**`saveSetScore(set, a, b, tbA, tbB)`**
- Requires `requireScoring`, the SETS engine and set number 1..count+1.
- Resets `pt_*`, then calls `storeSets`.

**`scoreTennisPoint(side)`** (point-by-point only)
- In a match tie-break: adds to the set score directly.
- At 6–6: adds to `tb_*`; when the tie-break is won the set becomes 7–6.
- Otherwise: adds to `pt_*`; a won game adds +1 to the set and resets the points.
- Refused once the match is decided.

**`storeSets`**
- Re-evaluates every set. A 7–6 tie-break set needs a consistent tie-break score.
- Tie-break points are cleared when they do not apply.
- The match score becomes the sets won.
- Status: **COMPLETED automatically when won, LIVE otherwise.**
- Set row, match row and audit are written in one transaction.

`checkCanComplete` refuses COMPLETED for SETS until a side has won.

### CRICKET (CricHeroes link)

**Storage**
- One `match_periods` row per innings: `side` A/B, `score_a` = runs, `wickets`, `balls` (overs×6+balls), `extras`.
- Match score = total runs per side.

**`saveInnings`**
- Requires `requireScoring` and the CRICKET engine. Innings number is 1..innings_per_side×2.
- Side is A or B. No negatives.
- Wickets ≤ max(1, team_min−1). Balls of the current over are 0–5.
- Total balls ≤ overs×6. Extras ≤ runs.
- Innings are entered in order, and the same side cannot bat twice in a row.
- The status is not changed.

**Summary text:** "Target for the side batting second: X+1", "Chasing X+1", "won by N wickets", "won by N runs", "Scores level".

**Native gaps:** the UI only offers innings 1–2; there is no super over; a tied knockout cricket match cannot be finalised.

**CricHeroes link** (`LiveLink`)
- Optional, cricket only.
- https, host cricheroes.com/.in or a subdomain, path longer than "/".
- It is only opened; scores are never imported.

## 3. Live scoring, history, final results, conflicts

**`LiveScore.tap(a, b, sideA, ±1)`**
- Null counts as 0. Returns null if a score would go below 0, so nothing is sent.
- Penalties are kept only if the score is still level.

**Simple scores (UI)**
- Every tap saves immediately through `updateScore` with the current `version`.
- + is enabled only while LIVE; − only while LIVE and above 0. There is no Save button.
- "Score details" dialog: exact score, note and shoot-out. Not available while UPCOMING or POSTPONED.
- The period spinner saves on change.

**Set sports (UI)**
- The big numbers show only the current set.
- + calls `saveSetScore(currentSet, a+1 or b+1)`; tennis uses `scoreTennisPoint`.
- − takes back one point of the current set only (hidden for point-by-point tennis).
- Buttons are enabled only while LIVE and `currentSet != 0`.
- "Correct a set" edits any set, including its tie-break.

**`requireScoring`** (sets, innings, events): permission, not final, and status LIVE or COMPLETED.

**Two meanings of "period"**
- `matches.current_period`: 0 = not started; 1..periods; periods+1 = Extra time; periods+2 = Shoot-out.
- `match_periods`: the set or innings rows.

**Match events**
- Types: Goal, Own goal, Yellow card, Red card, Foul, Substitution, Time-out, Other.
- Side A/B, minute 0–300, player optional. Requires `requireScoring`.
- Shown only if `track_events=yes`. Events change neither the score nor the audit.

**`score_audit`** (one line per `writeMatch`)
- Actions: SCORE_UPDATE, FINALISED, CORRECTION, STATUS, REOPENED.
- `describe(a, b, status)` = "a - b (STATUS)" or "no score (STATUS)". Final matches show "FINAL".

| Action | new_score |
|---|---|
| STATUS | `describe(score, newStatus)` |
| SCORE_UPDATE (SCORE/RESULT) | `describe(a, b, status)` + ", penalties x - y" |
| SCORE_UPDATE (SETS) | "<Unit> n: a - b; setsA - setsB (STATUS)" |
| SCORE_UPDATE (CRICKET) | "Innings n (side A): runs/wkts in O.B overs; totals (STATUS)" |
| FINALISED | "a - b (FINAL)" |
| REOPENED | "a - b (COMPLETED)" + reason |
| CORRECTION | "a - b (FINAL)" + reason |

- History is visible to Faculty, Core, Asoo Core and the Coach of the sport, newest first.
- UI format: "yyyy-MM-dd HH:mm  Name\nACTION: old  ->  new\nReason: …".

**Provisional vs final**
- COMPLETED and not final = "Provisional result…".
- `finaliseMatch`:
  - Permission: Faculty; Core if `core_can_finalise`; the Coach of the sport.
  - The match must be COMPLETED with a score, a SETS match must be decided, and a winner must exist if one is needed.
- `reopenMatch(reason)`: `is_final=0`, the status stays COMPLETED.
- `correctFinalResult(reason)`: SCORE/RESULT only; the result stays final.
- While final, nobody (Faculty included) can change the score, status or events.

**Optimistic concurrency**
- `UPDATE … WHERE version = expected`, then `version+1`.
- If 0 rows change, ConflictException: "Someone else updated this match a moment ago…".
- The UI re-reads after every attempt.

## 4. Statuses and fixtures

**Statuses:** UPCOMING, LIVE, PAUSED, COMPLETED, POSTPONED. A final match is shown as "FINAL".
- There is no transition graph.
- COMPLETED needs a score (and a decided match for SETS). Final matches are frozen.

**Fixture fields**
- Two different APPROVED registrations of the same category.
- `date` `yyyy-MM-dd` required (UI default today). `time` `HH:mm` optional (UI default 16:00).
- `venue` optional ("to be announced"). `round` required free text (it matters for medals: "Final", "Third place").
- `assigned_to`: an active Asoo Core. `external_url`: a CricHeroes link (cricket only).

**Fixture rules**
- Teams cannot change once there is a score.
- The version is checked and no audit line is written.
- Order: date, time, round.
- Delete is allowed even for final results, and cascades.
- There is no automatic bracket generation.

## 5. Heats and finals (TIMED / MEASURED)

**Rounds**
- `stage` HEAT or FINAL. One final per category; heats only for TIMED with `heats=yes`.
- MEASURED has a final only. Editing is refused once the round is official.

**Entries**
- APPROVED registrations of the category, not entered twice.
- TIMED: `lanes` (default 8), unique lanes, a lane per entrant.
- MEASURED: throwing order is auto-assigned.
- Removing an entrant re-ranks the round.

**Completing a round** needs every normal entrant to have a result: a time, or at least one attempt (fouls count).

**Times**
- `parseTimeMs` accepts "12.34" or "1:02.35" (comma allowed as the decimal point); seconds after a colon must be < 60.
- `formatTime` shows hundredths, truncated.
- DNS and DNF clear the time; DQ keeps it.

**Attempts**
- Number is 1..attempts+extra, taken in order. Extra attempts only for finalists.
- A foul has no distance. `parseDistanceCm` reads metres with 2 decimals.

**Ranking** (`EventRanking`)
- **Timed:** fastest first among normal entrants with a time.
  - Ties share a position (1, 2, 2, 4).
  - `qualified = position ≤ qualify_per_heat` (heats only).
  - `fastestNonQualifiers(n)` picks the fastest non-qualified entrants.
- **Measured:**
  - Ordered by best valid throw. With "Second-best", ties are broken by the 2nd, 3rd … best throws.
  - Only fouls gives no position. Ties share a position.
  - `finalists(...)` ranks using the first `attempts` attempts only.

**`createFinalFromHeats`**
- Every heat must be official.
- Finalists = the qualified entrants plus the `fastest_losers` fastest of the rest. They must fit in the lanes.
- Lanes are assigned by heat time, fastest in lane 1.
- The final's date = max(today, heat 1's date). Venue and assignee are copied from heat 1.

**`finaliseRound` / `reopenRound(reason)`** follow the same permissions as matches. A final round is shown as "OFFICIAL".

**event_audit details:** "Status: LIVE", "Lane 2 Name: 12.34", "Name, attempt n: 12.45 m / foul", "Name: DQ", "Results made official", "Results reopened".

## 6. Standings (never stored)

**What counts**
- One row per APPROVED registration.
- Only final matches with a score. The score is sets won for SETS, runs for CRICKET, 1/0 for RESULT.

**Points:** pts_win / pts_loss, or pts_draw on equal scores.
- **Native quirk:** penalties are ignored here, so a match decided on penalties counts as a draw in a league table.

**Order:** points, then goal difference, then scored, then name. Positions are index+1.

**Columns by engine**
- SETS: P W L +/- Pts.
- CRICKET: P W L T Pts.
- RESULT: P W D L Pts.
- SCORE: P W D L +/- Pts.

**Other formats**
- Knockout: grouped by round name, showing "Went through: X" (penalties count).
- TIMED/MEASURED: the placings of the final.

## 7. Medals (counts only, no points)

**How many medals a category awards** (`countFor(medals)`)
- "No…" → 0.
- Contains "bronze", or empty → 3.
- Contains "silver" → 2.
- Otherwise → 1.

**Where medals come from**
- **TIMED/MEASURED:** the **official FINAL** round only. Positions 1/2/3 by `position`; ties share a medal.
- **Knockout:** final matches with a winner (penalties count):
  - A round named Final ("final", "finals", "the final", "grand final"): winner gold, loser silver.
  - A round containing "third", "3rd" or "bronze": the winner gets bronze.
- **League:** only when every match of the category is final. The top 3 rows with played > 0 by index.
- Reopening a result removes its medals until it is final again.

**Who gets the medal**
- The registration (team or individual). A team medal counts **once** for its branch.

**Medal table**
- Every **active** branch, including those with zero medals.
- Sorted by gold, silver, bronze, then name. Ranks are shared when all three counts are equal. Total = G+S+B.

## 7a. NEW: GYM — Powerlifting (owner requirement 2026-10-31; not in the native app)

GYM means **powerlifting**: Squat, Bench Press and Deadlift. **Not gymnastics.**

### Requirements (from the owner)

- **Format:** individual lifters, branch representation. Each of the three events allows up to **3 attempts**.
- **Each attempt records:** its number, the weight in kg, and success or failure. Every attempt is kept, failed ones included, with its history.
- **Best lift** per event = the highest **successful** attempt. Failed attempts never count. If all three attempts of an event fail, the best lift of that event is **0 kg** (owner decision 2026-10-31).
- **Total** = best squat + best bench press + best deadlift. Calculated automatically. A lifter who failed one event is **not** disqualified: the other two bests still count (no "bomb-out" rule; owner decision 2026-10-31).
- **Categories** are configurable by gender and weight division. **No hard-coded divisions.** Lifters are assigned to a category, and rankings never mix categories.
- **Weigh-in:** each lifter's actual body weight is recorded and checked against the division of their category (owner decision 2026-10-31).
- **Ranking:** by total within the category. **Equal totals: the lighter lifter ranks higher** (owner decision 2026-10-31). Medals (gold, silver, bronze) come only from **official** results and feed the **existing** medal table. There is no separate medal system.
- **Permissions:** the existing roles only.
  - Faculty and Core (and the Coach of the sport) configure the competition.
  - The assigned Asoo Core enters attempts.
  - A Branch CR registers their own branch's lifters.
  - Visitors see public results.
- **Offline and sync:** everything is saved locally and synced through the existing engine (revision counter, one row per transaction, conflicts, official-result locking, audit history).
- **Validation:**
  - At most 3 attempts per event.
  - The weight is a positive number.
  - Attempts belong to the right lifter and event.
  - No ranking outside the lifter's category.
  - Official results are locked.

### Design (fits the existing model; no schema change, no Firestore rule change)

Checked against the native code and `firestore.rules` on 2026-10-31:
- `categories.engine` is free text with no CHECK, and the rules never read it.
- `event_entries.time_ms` and `event_attempts.distance_cm` are nullable INTEGER columns.
- The rules never look at `foul` or `distance_cm`.
- The assigned Asoo Core may change every `event_entries` column except `round_id` and `registration_id` while the round is not official, so weigh-in needs no rule change.

**Template**
- A new catalogue template: key `powerlifting`, name "GYM — Powerlifting", engine **`POWERLIFTING`** (a new engine value).
- Rule fields:
  - `gender`: a choice of Men / Women / Open.
  - `body_weight_min_kg` and `body_weight_max_kg`: whole kilograms, 0 = no limit. Together they define the weight division. They are template number fields, which the native form accepts only as whole numbers.
  - `attempts_per_lift`: fixed at 3.
  - `medals`.
  - The standard `teams_per_branch` and `max_entries`.
- Participation is fixed Individual.
- **Each category is one division**, for example "Men's 66–74 kg". Organisers create as many as they need from the presets "Men's", "Women's" and "Open". **No division list is built in.**
- **Gender** is part of the category, as for every other sport ("Men's Singles"). A lifter's gender is therefore the category they are registered in, and rankings never mix genders because they never mix categories.
- Saving a category: if both limits are set, the maximum must be greater than the minimum.

**Division boundaries (exact rule)**
- A body weight **W** fits a division when **min < W ≤ max**: the lower limit is excluded and the upper limit is included. This is the usual "up to and including" convention ("−74 kg").
  - With min = 0 there is no lower limit (any W > 0).
  - With max = 0 there is no upper limit, for example the "120+ kg" class (min 120, max 0, so W > 120).
- **Adjacent divisions never overlap:** 66–74 kg holds 66.01 to 74.00, and 74–83 kg holds 74.01 to 83.00. A lifter at exactly 74.00 kg fits only 66–74.

**Competition**
- One `event_rounds` row per category, with stage FINAL.
- The existing statuses, `is_final` (official), version check, assigned Asoo Core and `event_audit` all apply unchanged.

**Lifters**
- `event_entries` rows, for APPROVED registrations of that category only. That is the existing check, and it makes ranking a lifter in the wrong category impossible.
- `lane` = lifting order.

**Weigh-in (body weight)**
- Stored in `event_entries.time_ms`, which this engine does not otherwise use, in **hundredths of a kilogram** (kg × 100, for example 73.45 kg = 7345). That is the same integer convention as the lifts.
  - `null` = not weighed in yet.
  - A new column would break the native clients and need a rule change, so it is not used.
- Who may record it: the same people who may enter results (`saveTimedResult` permissions): Faculty, Core, the Coach of the sport, and the assigned Asoo Core. Only while the round is not official.
- Validation:
  - The weight is positive, has at most 2 decimals and is at most 999.99 kg (the existing `Measure` parsing).
  - It must fit the category's division. Otherwise the save is refused: "<Name> weighs 76.20 kg, which is outside this category (66–74 kg). Register the lifter in the right weight category."
  - A registration's category cannot change on edit (existing rule). A lifter in the wrong division is therefore withdrawn and registered again in the right one, so no lifter is ever counted in two divisions.
- History: every weigh-in or correction writes an `event_audit` line, for example "Name: body weight 73.45 kg".
- **Attempts can only be entered after a valid weigh-in.** That guarantees the tie-break below always has a body weight.

**Attempts**
- `event_attempts` rows.
- `number`: 1–3 = Squat attempts 1–3; 4–6 = Bench Press 1–3; 7–9 = Deadlift 1–3. UNIQUE(entry_id, number) keeps exactly one row per attempt, so a duplicate attempt is impossible.
- `distance_cm` holds the weight in **hundredths of a kilogram** (kg × 100). This is the integer convention of the throws (`Measure.parseDistanceCm`: up to 3 digits and 2 decimals), so no floating-point value is ever stored or compared.
- `foul = 1` means **failed** (no lift). A failed attempt keeps its weight, so the history shows "120 kg ✗". (Native throws store null for a foul; Powerlifting keeps the weight.)
- Validation:
  - The weight is required, positive, has at most 2 decimals and is at most 999.99 kg. Negative, zero, non-numeric and over-precise input is refused.
  - At most 3 attempts per lift: any number outside 1–9 is refused.
  - Within a lift, attempts are entered in order ("Enter attempt N first."), as for throws.
  - **Weight progression (owner decision 2026-11-01):** within one lift, each attempt must weigh at least as much as the attempt before it. Squat, Bench Press and Deadlift are checked separately.
    - A failed attempt still counts for this rule, because it stays in the history. Repeating the same weight is allowed.
    - A lighter attempt is refused: "Squat attempt 2 cannot be lighter than attempt 1 (150.00 kg)."
    - A correction may not break the order either: "Squat attempt 2 cannot be heavier than attempt 3 (160.00 kg). Correct the later attempt first."
  - Success or failure is required.
- **Corrections:** saving an attempt number that already exists updates that row; it never adds a second one. The old value stays in `event_audit`, so nothing changes silently.
- **Attempts are never deleted**, failed ones included. The rules already forbid an Asoo Core to remove one, and the Flutter app offers no removal.

**Results** (computed in the existing ranking step `storeRanking`, in the same transaction as the attempt)
- Best lift per event = the highest successful attempt of that event, or **0** if none succeeded (decision 2026-10-31).
- Total = best squat + best bench press + best deadlift. All values are integer hundredths of a kg, so the sum is exact.
- Lifters ranked:
  - every lifter with a normal result status, a valid weigh-in and at least one attempt;
  - lifters marked DQ, DNS or DNF, and lifters with no attempt yet, get no position (the existing convention).
- **Order:**
  1. Higher total first.
  2. Equal totals: **lower body weight first** (decision 2026-10-31), compared as exact integers.
  3. Equal total **and** equal body weight: they **share the position** (1, 2, 2, 4) and a shared medal. This is the existing event tie convention, so no new sporting rule is invented.
- Stored: `best_cm` = the total (kg × 100) and `position` = the rank. The per-lift bests are computed from the attempts and are not stored.
- **Completing the round** (status COMPLETED) needs every lifter with a normal status to have a weigh-in and at least one attempt in each of the three lifts. A lifter who does not lift is marked DNS or DNF, as in races.

**Medals**
- `addMedals` treats POWERLIFTING like TIMED/MEASURED: the positions of the **official** final, `Medals.forPosition`, the `medals` rule and branch counting all come from the existing code.
- A provisional (not official) result never gives medals.
- **A lifter with a total of 0 kg** (every attempt failed) keeps their position in the ranking but is **ineligible for every medal** (owner decision 2026-11-01). No other lifter moves up: the medal is simply not awarded. A 0 kg lifter alone in a category therefore gets no gold.

**Audit**
- Each attempt writes the existing SCORE_UPDATE line, for example "Name, Squat attempt 2: 110.00 kg ✓" or "… 120.00 kg ✗".

**Compatibility**
- Native clients do not know the POWERLIFTING engine, so they could show such a category wrongly.
- The Flutter app replaces the native app (same applicationId), so this is acceptable. It is documented as a known limitation for any native client still installed.

### Owner decisions (final)

| # | Date | Question | Decision |
|---|---|---|---|
| 1 | 2026-10-31 | Three failed attempts in one event | That event counts **0 kg**; the lifter is **not** disqualified; the other two bests still count |
| 2 | 2026-10-31 | Body weight | **Recorded at weigh-in** and **validated** against the category's division (min < W ≤ max) |
| 3 | 2026-10-31 | Equal totals | The **lighter** lifter ranks higher; equal total and body weight share the position |
| 4 | 2026-11-01 | A total of 0 kg | Stays in the ranking, **ineligible for all medals** |
| 5 | 2026-11-01 | Attempt weights | Within each event, every attempt is **equal to or heavier than** the previous one; a lighter attempt is refused; failed attempts stay in the history |

No Powerlifting question is open. Medals count only official results and feed the existing branch medal table.

## 8. Exports (role-filtered)

**CSV format**
- UTF-8 BOM and CRLF line endings. Quoting where needed.
- **Formula-injection guard:** a leading `= + - @` gets a `'`, unless the cell is a number.

**Files**
- Branch: registrations, fixtures (Won/Lost/Draw for final matches), medals CSV, report PDF.
- Festival: branch list, medal table + medal list, all registrations, fixtures, festival report PDF.
- Category: registrations, standings + medals, event results (provisional or official).
- Registration CSV adds "Contact phone" only if the exporter may see phones.
