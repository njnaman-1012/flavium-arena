# FLAVIUM Arena: UI audit for the Flutter rewrite

This is a read-only audit. Nothing was changed. Every fact below comes from the code.

**Path abbreviations used below:**
- `ui/` = `A:\sem5\MAD\app\src\main\java\in\flavium\arena\ui\`
- `layout/` = `A:\sem5\MAD\app\src\main\res\layout\`
- `drawable/` = `A:\sem5\MAD\app\src\main\res\drawable\`
- `values/` = `A:\sem5\MAD\app\src\main\res\values\`
- `debug/` = `A:\sem5\MAD\app\src\debug\`

**App basics:**
- App name is "FLAVIUM Arena" (`values/strings.xml`). versionName is "1.0", minSdk 24 (`A:\sem5\MAD\app\build.gradle.kts`).
- UI libraries: appcompat, material 1.14, Firebase Auth and Firestore.
- There is no SwipeRefresh, FAB, Snackbar or ProgressBar anywhere. Busy work shows a non-cancellable AlertDialog with a message.

---

## 1. Navigation structure

### Launch and onboarding
- **Launcher:** `ui/main/MainActivity` (`A:\sem5\MAD\app\src\main\AndroidManifest.xml`). Every other activity is non-exported and declared plainly.
- **First run:** if `Session.hasSeenOnboarding()` is false (SharedPreferences `flavium_session`, key `onboarding_seen`), MainActivity starts `OnboardingActivity` and finishes itself.
- **OnboardingActivity** (`layout/activity_onboarding.xml`, `item_onboarding_page.xml`):
  - A ViewPager2 with 3 pages and a row of dots.
  - Pages (illustration `ill_onboard_1/2/3`, title, text):
    1. "Every Sport in One Place" / "Browse all FLAVIUM sports and categories, see who has registered and find when and where each match is played."
    2. "Live Scores as They Happen" / "Organisers update scores from the ground, so you can follow every match without leaving your seat."
    3. "Points Tables and Results" / "Standings are worked out from finalised results, so the table you see is always the official one."
  - **"Explore the festival"** (filled button): marks onboarding seen, then `openHome()` (clears the task). The visitor uses the app as Guest with no account.
  - **"Organiser login"** (Soft button): marks onboarding seen, then `startActivities([MainActivity with CLEAR_TASK, LoginActivity])`, so Back from Login returns to Home.
  - It can be re-opened later from More → Settings → "Onboarding".
- **Database failure:** if the DB cannot open, any BaseActivity replaces its content with plain text: "FLAVIUM Arena could not open its database.\n\nYour existing data has not been changed. Close the app and install a corrected version.\n\nDetails: …" (`ui/common/BaseActivity.java`).

### MainActivity shell (`layout/activity_main.xml`, `res/menu/bottom_nav.xml`)
- Layout from top to bottom:
  - Sync banner (`tvSyncBanner`, hidden by default)
  - Fragment container
  - 1dp `stroke` divider
  - BottomNavigationView
- Tabs (labels always shown, no active-indicator pill):

| Tab | Icon | Fragment |
|---|---|---|
| Home | `ic_home` | HomeFragment |
| Discover | `ic_discover` | DiscoverFragment |
| Matches | `ic_matches` | MatchesFragment |
| More | `ic_more` | MoreFragment |

- Tabs are swapped with `replace()` and no back stack. A new fragment is created on every selection, so system Back from any tab exits the app.
- `selectTab(id)` lets a tab switch tabs programmatically. Two flags pass state into the Matches tab:
  - `openResultsTab` selects the Results sub-tab.
  - `openOnlyMine` sets the "Assigned to me" filter, honoured only for an Asoo Core.

### Back behaviour
- Every secondary screen uses a toolbar (`layout/toolbar.xml`, MaterialToolbar, back icon `ic_back`). The up arrow calls `finish()`.
- **LoginActivity** overrides Back: from the email/password form it returns to the role cards; from the role cards it closes.
- **`openHome()`** (MainActivity with NEW_TASK|CLEAR_TASK) runs after login, logout, Faculty setup and "Explore". It clears the whole back stack.

### How each screen is reached

| Screen | Reached from |
|---|---|
| LoginActivity | Onboarding "Organiser login"; Home role card (guest); More "Organiser login" |
| FacultySetupActivity | Login role panel link "Set up the first Faculty account" (only while no Faculty exists) |
| SportsActivity | More "Manage sports" (Faculty/Core); Home role card "Manage sports" (Faculty/Core) |
| SportCatalogueActivity | SportsActivity "Add sport" |
| CategoriesActivity | Discover tiles; Home sport tiles; SportsActivity rows; after adding a sport from the catalogue |
| CategoryDetailActivity | CategoriesActivity rows |
| CategoryEditActivity | CategoriesActivity "Add category"; CategoryDetail "Edit category settings" |
| RegistrationsActivity | CategoryDetail card "Teams and participants" |
| RegistrationEditActivity | RegistrationsActivity add/tap; BranchPage "Register a team or participant" (after a category chooser) or a team tap |
| FixturesActivity | CategoryDetail card "Fixtures and scores" (one category); More "Search all fixtures" (whole festival) |
| FixtureEditActivity | Fixtures "Add fixture" (inside a category only); MatchDetail "Edit fixture details" |
| MatchDetailActivity | Home "Live and upcoming"; Matches tab; Fixtures list; BranchPage; Standings (knockout) |
| RoundsActivity | CategoryDetail card (race or throw categories) |
| RoundEditActivity | Rounds add; RoundDetail "Edit date, venue and scorer" |
| RoundDetailActivity | Matches tab (heat/final rows); RoundsActivity; Standings final placings |
| StandingsActivity | Home "Points tables" chooser dialog; CategoryDetail standings card; Medals "Medals won" rows; BranchPage medal rows |
| MedalsActivity | Home medal rows and forward arrow; More "Medal table" |
| BranchesActivity | More "Branches" |
| BranchPageActivity | Branches rows; Medals table rows; Home card (Branch CR); More "Manage <branch>" (Branch CR) |
| BranchEditActivity | Branches row "Edit" action / "Add branch" (Faculty) |
| ReportsActivity | More "Reports and downloads" |
| CloudActivity (Sync status) | More "Sync status" |
| UsersActivity | More "Accounts and roles" (Faculty/Core) |
| SettingsActivity | More "Administrative settings" (Faculty) |
| SelfTestActivity (debug only) | More "Permission self-test" |

`EXTRA_ONLY_MINE` is read by FixturesActivity, but no screen passes it. It is vestigial.

---

## 2. Screen inventory

### Roles (`model/Role.java`, `auth/AccessControl.java`)
- **Labels:** Faculty, Core, Coach, Asoo Core, Branch CR (stored value `CAPTAIN`). A null or inactive user is the public: "Public visitor", shown as "Guest".
- **Faculty:** everything.
- **Core (admin):** everything except the Faculty-only actions: settings, admin log, branches, and Faculty/Core accounts.
- **Coach:** "sport admin" only inside assigned sports, applied through `userIn(sportId)`. Inside those sports they manage categories, registrations, fixtures and finalising.
- **Asoo Core:** scores only matches or rounds assigned to them, and only while not final.
- **Branch CR:** registers and edits only their own branch's entries until approved. After approval they can change only the logo.
- **Staff** = Faculty, Core, Asoo Core. Staff and a Coach in their sport see phone numbers, pending/rejected entries and score history.
- **Finalise/correct:** Faculty always; Core only when the setting "Cores may finalise results" is on; Coach in their sport.
- **Accounts:** Faculty manages every role. Core manages Asoo Core accounts, plus Branch CR accounts only when "Cores may appoint Branch CRs" is on.

### Refresh model (all screens)
- **BaseActivity** (`ui/common/BaseActivity.java`):
  - `onStart` registers a `Cloud.Observer` and calls `Cloud.onForeground()`. `onStop` removes it and calls `onBackground`.
  - `onResume` re-reads the user and shows any session-end message once, then each screen calls `refreshScreen()`.
- **`onCloudChanged()`** (shared data changed from another device):
  1. If the session was taken over: log out, sign out of the cloud, show "You have been logged out because this account signed in on another device."
  2. Re-read the user and call `refreshScreen()`.
  3. Show all cloud notices joined by blank lines in one message dialog.
  4. If the watched record changed, add: "This record was just changed on another device. What you typed here is kept. Go back without saving to see the new version."
- **`onSyncStatusChanged()`** is light: only the MainActivity banner, SettingsActivity's setup panel and CloudActivity react.
- **MainActivity.refreshScreen** calls `reload()` on the resumed BaseFragment.
- **Edit screens** call `watchRecord(table, id)`; `saveCarefully()` asks before overwriting.
  - Used by BranchEdit, CategoryEdit, and RegistrationEdit (Save, Approve, Reject).
  - Not used by FixtureEdit or RoundEdit.
  - Dialog: "This record was changed on another device after you opened it. Save your version anyway? It replaces the other change." Buttons "Save mine" / "Cancel".
- **Every write** goes through `attempt()`: success calls `Cloud.requestSync()`; `ArenaException` shows its message; SQLite errors show "The database could not complete this, and nothing was changed. Close the app and try again.\n\nDetails: …".
- **`runBusy(msg, work, done)`** shows a non-cancellable message dialog and runs on one background thread. Unexpected errors show "Something went wrong and this could not be completed."
- **Shared dialog helpers:**
  - `showMessage` uses `dialog_confirm.xml`: `ic_info` in an indigo circle and one "OK" button.
  - `confirm(q, yes)`: `ic_close` in a red circle, "Yes" / "Cancel".
  - `showDialog(msg, icon, danger, pos, neg, run)` is the general form. Danger only changes the circle to red; the positive button stays filled indigo.
  - Toasts are used for success.
- **Pickers:** date picker writes `yyyy-MM-dd`; time picker defaults to 16:00 and writes `HH:mm`. Long-press clears either field.
- **Downloads:** a screen that overrides `downloadNames()` gets a toolbar icon `ic_download` ("Download").
  - One option downloads directly. Several options open a "Download" list dialog with Cancel.
  - Busy text: "Preparing the file...". Android's Save-as (SAF CreateDocument, CSV `text/csv` or PDF `application/pdf`) follows.
  - Result toasts: "Saved <file>" or "Download cancelled". Errors: "This device has no app for choosing where to save a file." / "The file could not be saved: …".
  - Content is filtered by role (`export/ExportService`).

### MainActivity sync banner (`ui/main/MainActivity.showSyncState`)
- Shown only when the device is cloud-connected. Background `banner_background` (#FFF3CD), text `banner_text` (#664D03) at 13sp, padding 16/8.
- Text by state:
  - Offline, 0 pending: "You are offline. You can keep working; changes sync automatically when you are back online."
  - Offline, N pending: "You are offline. N change(s) will sync automatically when you are back online."
  - Online, pending, no error: "Syncing N change(s)..."
  - Online, pending, with error: "Sync temporarily unavailable. We'll retry automatically."
  - Otherwise hidden.

### Home tab (`ui/main/HomeFragment.java`, `layout/fragment_home.xml`)
Refreshes on resume and on cloud change. Content, top to bottom:

1. **Greeting**
   - 44dp indigo circle avatar with the initial, or "G" for a guest.
   - "Good morning" before 12:00, "Good afternoon" before 17:00, otherwise "Good evening". Logged-in users get ", FirstName" appended.
2. **Four quick actions** (54dp lavender circles, `ic_*` tinted primary, 12sp label):
   - Sports → Discover tab
   - Live scores (`ic_live`) → Matches tab, Upcoming
   - Results (`ic_result`) → Matches tab, Results
   - Points tables (`ic_table`) → "Points table for" list dialog of "Sport: Category". Empty: "No categories have been added yet."
3. **Banner carousel** (ViewPager2, 132dp, with dots):
   - Page 1, indigo gradient: tag "FLAVIUM ARENA", "Every match, live", "Follow scores as the organisers update them.", `ill_football`.
   - Page 2, teal gradient: tag "POINTS TABLES", "Who is on top?", "Standings change as soon as a result is finalised.", `ill_board`.
   - Banners have no tap action.
4. **"Medal table"**
   - Forward arrow → MedalsActivity.
   - Up to 3 `item_medal_row` rows, only branches with medals; each row → MedalsActivity.
   - Empty: "No medals have been decided yet."
5. **"Live and upcoming"**
   - Forward arrow → Matches tab.
   - Up to 3 `row_item` cards: underway (LIVE/PAUSED) first, then UPCOMING. Tap → MatchDetail.
   - Empty: "No live or upcoming matches right now."
6. **Role card** (lavender `bg_card_soft`, `ill_board` picture, action text in primary bold with `ic_forward`):
   - Faculty/Core (`canViewDashboard`): "N registrations waiting for approval and M results waiting to be finalised." Action "Manage sports" → SportsActivity.
   - Asoo Core: "You have N assigned matches that are not final yet." Action "Open my matches" → Matches tab with onlyMine.
   - Coach: "You are the Coach for <sports>. You manage their categories, registrations, fixtures and results." or "You are a Coach. Faculty has not assigned a sport to you yet." Action "Open sports" → Discover.
   - Branch CR: "You are the Branch CR of <branch>. Register your teams and follow their fixtures." Action "Manage my branch" → BranchPage.
   - Guest: "Are you an organiser? Log in to update scores and manage the festival." Action "Organiser login" → Login.
7. **"Sports"**
   - Forward arrow → Discover.
   - First 4 sports as 2-per-row tiles (`item_tile`): illustration from the sport name, plus "N category/categories". Tap → CategoriesActivity.

### Discover tab (`ui/main/DiscoverFragment.java`, `layout/fragment_discover.xml`)
- Page title "Discover".
- Teal gradient hero: "ALL SPORTS" / "Pick a sport to follow" / "See its categories, teams, fixtures and points table." with `ill_trophy`.
- All sports as 2-column tiles. Tap → Categories.
- Empty: "No sports have been added yet."

### Matches tab (`ui/main/MatchesFragment.java`, `layout/fragment_matches.xml`, `sheet_filter.xml`)
- Title "Matches" with a filter icon (`ic_filter`). TabLayout with "Upcoming" and "Results".
- **Upcoming** = every match or round that is not final, including live, completed-but-not-finalised and postponed. **Results** = finalised ones.
- Heats and finals (EventRound) appear in the same list via `Ui.roundRow(r, true)`. Their tap opens RoundDetail; match rows open MatchDetail.
- Filter note under the tabs, in primary colour: "Sport: X  |  Assigned to me".
- **Filter bottom sheet:**
  - Rounded-top white sheet with a grey handle, "Filters" title and a "Done" text button.
  - "Sport" chips: "All sports" plus one per sport; single selection, required.
  - "Show" chips, **Asoo Core only**: "All matches" / "Assigned to me".
  - "Reset" button.
  - Dismissing the sheet re-filters the list.
- **Empty state** (`view_empty`, `ill_empty` picture):
  - Upcoming: "No upcoming matches" / "Fixtures appear here as soon as they are scheduled."
  - Results: "No results yet" / "Results appear here once a Core has finalised them."
  - Both show a "Browse sports" button → Discover.
- **Match card** (`Ui.matchRow`):
  - Sport illustration in the circle.
  - Title "A vs B". Individuals show "Name (CODE)".
  - Subtitle "Sport, Category, Round\nDate Time, Venue".
  - Badge: status label (UPCOMING/LIVE/PAUSED/COMPLETED/POSTPONED, or "FINAL" when finalised), plus "\nA - B" when there is a score.
- **Round card** (`Ui.roundRow`):
  - Title "Category: Heat N" or "Category: Final".
  - Subtitle "Sport\nDate Time, Venue\nN entrants".
  - Badge: status, or "OFFICIAL" when final.

### More tab (`ui/main/MoreFragment.java`, `layout/fragment_more.xml`, `item_setting_row.xml`)
- Page title "Profile Settings".
- 56dp avatar circle, name and role line:
  - Guest: "Guest" / "Public visitor (no account needed)".
  - Logged in: "<Role>[, <branch>]  |  <email>".
- Rows: 22dp icon, 14sp label, optional 13sp grey value, chevron and a 1dp divider. Sections are 18sp bold with 26dp top margin.

| Section | Row (icon) | Visible to | Action |
|---|---|---|---|
| Organiser tools (only if Faculty/Core/Asoo) | Manage sports (`ic_trophy`) | Faculty, Core | SportsActivity |
| | Accounts and roles (`ic_users`) | Faculty, Core | UsersActivity |
| | Administrative settings (`ic_shield`) | Faculty | SettingsActivity |
| | My assigned matches (`ic_matches`) | Asoo Core | Matches tab, onlyMine |
| My sports | <coach sport names> or "No sports assigned yet" (`ic_trophy`) | Coach | Discover tab |
| My branch | "Manage <branch>" (`ic_users`) | Branch CR | BranchPage |
| Festival | Medal table (`ic_trophy`) | all | MedalsActivity |
| | Branches (`ic_users`) | all | BranchesActivity |
| | Sync status (`ic_live`) | all | CloudActivity; value: "" / "Offline" / "Syncing" / "Synced" / "N waiting" |
| | Reports and downloads (`ic_download`) | all | ReportsActivity |
| | Search all fixtures (`ic_search`) | all | FixturesActivity (all categories) |
| | Browse sports (`ic_trophy`) | all | Discover tab |
| Settings | [debug only] Permission self-test (`ic_shield`) | all, debug builds | SelfTestActivity |
| | Onboarding (`ic_slides`) | all | OnboardingActivity |
| | About (`ic_info`) | all | Message: "FLAVIUM Arena <ver>\nSports, fixtures, live scores, points tables and medals for the FLAVIUM festival, kept up to date on every device." |
| | Change my password (`ic_edit`) | logged in | `dialog_password` |
| | Organiser login (`ic_login`) | guest | LoginActivity |
| | Log out (`ic_logout`, red label and icon) | logged in | Dialog with `ic_logout`, "Are you sure you want to log out?" "Log out" / "Cancel"; then logout, cloud signOut, openHome |

- Footer: "Version <versionName>" at 12sp in hint colour.

### Change password dialog (`BaseActivity.showChangePasswordDialog`, `layout/dialog_password.xml`)
- Title "Change my password".
- Fields "Current password" and "New password" (hint "At least 8 characters, with a letter and a number").
- Buttons Save / Cancel. Success toast "Password changed".

### LoginActivity (`ui/auth/LoginActivity.java`, `layout/activity_login.xml`)
**Step 1, role cards** (title "Organiser login"):
- Intro: "Organisers log in here. Choose the role you were given. Choosing a role does not grant it: your account decides what you can do."
- Five `item_link_card` cards, in layout order. Each has a 52dp lavender circle with a primary-tinted icon, title "<Role> Login" and a subtitle in primary:

| Card | Icon | Subtitle |
|---|---|---|
| Faculty Login | `ic_shield` | "Super admin of the festival" |
| Core Login | `ic_trophy` | "Festival administration" |
| Asoo Core Login | `ic_live` | "Match operations and scoring" |
| Coach Login | `ic_result` | "The sports assigned to you" |
| Branch CR Login | `ic_users` | "Teams of your own branch" |

- Text link "Set up the first Faculty account", visible only while `!repo.hasFaculty()`.
- Footer: "Just here to follow the festival? You do not need an account. Go back and browse freely."

**Step 2, form** (title "<Role> Login"):
- "Enter the email and password of your account."
- Email field ("Enter email"), Password field ("Enter password").
- "Log in" button.
- "Choose a different role" text link back to step 1.
- Hidden `panelDev` slot (debug helper only).

**Login logic:**
- **Cloud connected:** online sign-in with busy text "Signing in...".
- **Cloud configured but not connected:** "Connecting..." busy, then:
  - Connected: sign in online.
  - Local data in the way: dialog (danger style) "This device has festival data that is not part of the festival online. To log in, it switches to the online festival. A backup copy of this device's data is kept on the device." Buttons "Switch and log in" / "Cancel".
  - Otherwise: local login.
- **Session take-over dialog:** an account has one live session at a time. If it is already signed in elsewhere, the person is asked:
  - Online: message "This account is signed in on another device. Log out there first, or sign that device out and continue here." (`cloud/Cloud.java`). Buttons "Sign out the other device" / "Cancel".
  - Local: "This account is already logged in on <device> (last active yyyy-MM-dd HH:mm). Log out there first, or sign that session out and continue here." (`data/SessionStore.java`). Buttons "Sign out the other session" / "Cancel".
  - Confirming retries with takeOver = true.
- **Success:** toast "Logged in as <Role>", then `openHome()`.

### FacultySetupActivity (`ui/auth/FacultySetupActivity.java`, `layout/activity_faculty_setup.xml`)
- Title "First Faculty account".
- Body: "This screen creates the first Faculty (Super Admin) account. It works once, and only for the Faculty email written into the app's configuration. After that, more Faculty accounts can be added only by Faculty."
- Yellow banner status:
  - Email configured: "Only the festival's Faculty email can be used here. Type it below to continue."
  - No email configured: "This version of the app has no Faculty email, so the first Faculty account cannot be created on it. Ask the organisers for the version prepared for the festival." The button is disabled.
- Fields: "Full name", "Authorised Faculty email", "Choose a password" (hint "At least 8 characters"), "Repeat the password".
- Bottom button "Create Faculty account". Mismatch: "The two passwords are not the same."
- Success: toast "Faculty account created", logged in, openHome.
- Refresh: if a Faculty already exists, toast "A Faculty account already exists." and finish.
- The authorised email comes from `values/config.xml` `faculty_email`.

### SettingsActivity: Administrative settings (`ui/admin/SettingsActivity.java`, `layout/activity_settings.xml`)
- **Faculty only.** Anyone else gets toast "Only Faculty can open administrative settings." and the screen finishes.
- Intro: "Only Faculty can open this screen. These switches decide how much authority a Core has."
- **Switch "Cores may finalise results"**: "When off, only Faculty can finalise a result or correct a final result. Cores can still enter and update scores."
- **Switch "Cores may appoint Branch CRs"**: "When off, only Faculty can add, change, deactivate or remove Branch CR accounts."
- Switches save on click, not on every check change.
- **"Put the festival online" panel**
  - Shown only when the cloud is configured and the connection is NOT_SET_UP or SETTING_UP.
  - Normal text: "One-time setup. The festival on this device (sports, categories, registrations, fixtures, results and accounts) becomes the festival every device shares, and other devices then connect by themselves. Do this once, on the device that holds the real festival. A backup copy of this device's data is kept first." Button "Put the festival online".
  - Interrupted text: "Putting the festival online was interrupted. It continues by itself while the app is open; you can also continue it now." Button "Continue".
  - Flow:
    1. Danger confirm: "Put the festival on THIS device online for everyone? Do this only on the device that holds the real festival data. It is done once." Buttons "Continue" / "Cancel".
    2. Dialog "Your online password": "You will log in on every device with <email> and this password. If you started before, enter the same password again." Password field (hint "Password (at least 8 characters)"), buttons Continue / Cancel.
    3. Busy: "Putting the festival online. This can take a few minutes..."
    4. Toast "The festival is online".
  - The panel also updates on `onSyncStatusChanged`.
- **"Administrative log"**: "Account, role and settings changes, newest first. Passwords are never recorded." Shown in a `bg_card` text block as "yyyy-MM-dd HH:mm  Actor\nACTION: detail" per entry. Empty: "Nothing recorded yet."

### CloudActivity: Sync status (`ui/admin/CloudActivity.java`, `layout/activity_cloud.xml`)
- Read-only, with no buttons. Lavender card holds a headline (18sp bold) and details, with a note below.
- States:
  - Connected: headline "Online" or "Offline". Details "Last synced: <time or 'not yet'>\nChanges pending: N", plus "\n\nSync temporarily unavailable. We'll retry automatically." on error. Note "Sync happens automatically."
  - Not online: "Offline" / "This device connects automatically when it is back online."
  - Local data in the way: "Not connected" / "Log in to connect this device to the festival."
  - Not set up or setting up: "The festival is not online yet". Faculty sees "Faculty puts it online once, from Administrative settings."; everyone else sees "It will appear here as soon as the organisers have put it online."
  - Otherwise: "Connecting..." with note "Sync happens automatically."
- Refreshes on resume, cloud change and sync-status change.

### UsersActivity: Accounts and roles (`ui/admin/UsersActivity.java`, `layout/activity_list.xml`, `dialog_user.xml`)
- **Faculty and Core.** Others get toast "Only Faculty and Cores can manage accounts." and the screen finishes.
- Header: "Tap an account to edit it, reset its password, deactivate it or remove it."
- Role filter spinner: "All roles", Faculty, Core, Coach, Asoo Core, Branch CR.
- Rows:
  - Title: name. Initial in the circle.
  - Subtitle: email, plus "\nBranch: X" (Branch CR), "\nSports: … / none assigned yet" (Coach), "\nDeactivated".
  - Badge: role label.
- Button "Add account".
- **Tapping an account you may not manage:** "You can see this account but you are not allowed to change it."
- **Options list** (title = name):
  1. "Edit details and role"
  2. "Send a password-reset email" (cloud connected) or "Reset password" (local)
  3. "Deactivate" or "Reactivate", with a confirm
  4. "Remove account", confirm "Remove the account of X?"
  5. "Assign sports" (Coach only)
  6. "Create the online login" (cloud connected only)
- **Add/Edit dialog** (title "Add account" / "Edit account"):
  - Full name, Email, Password (hidden when editing, hint "At least 8 characters").
  - Role spinner: only the roles you may manage. Default for a new account is Asoo Core.
  - "Branch this Branch CR manages" spinner: active branches only, shown only when the role is Branch CR.
- **After creating a Coach,** the "Sports of <name>" multi-choice dialog opens immediately. With no sports: "Add the sports first. A Coach is then assigned to one or more of them."
- **Cloud connected:** creating an account also creates its online login (busy "Creating the online login...", toast "Online login created").
  - "Create the online login" for an existing account opens dialog "Online login for X": "The person signs in with <email> and this password." Button Create.
- **Password reset:**
  - Online: busy "Sending the email...", then "A password-reset email was sent to <email>."
  - Local: dialog "Reset password for X" (hint "New password (at least 8 characters)"), toast "Password changed".

### ReportsActivity (`ui/admin/ReportsActivity.java`)
- Open to everyone. Each file contains only what the viewer may see.
- Header: "Tap a report and choose where to save it. CSV files open in Excel or Google Sheets."
- No toolbar download icon on this screen.

| Row | Description | Badge | Picture |
|---|---|---|---|
| Festival report | "Medal table, medals won and final results, ready to print" | PDF | `ill_board` |
| Medal table | "Gold, silver, bronze and total for every branch" | CSV | `ill_medal` |
| Branch list | "Branches with their registrations and medal counts" | CSV | `ill_medal` |
| All registrations | "Every team and participant, by branch, sport and category" | CSV | `ill_medal` |
| All fixtures and scores | "The schedule of the festival with scores and winners" | CSV | `ill_medal` |

### BranchesActivity (`ui/branches/BranchesActivity.java`)
- Everyone browses. Rows: branch code (e.g. "EXTC") in the circle, rendered at 11sp when longer than 2 characters; name; "N registrations".
- Header:
  - Faculty: "Tap a branch to view it, or use Edit to manage it."
  - Others: "Tap a branch to see its teams, fixtures and results."
- **Faculty** (`canManageBranches`) also gets:
  - A row-end "Edit" pill (`tvRowAction`) → BranchEdit.
  - "Add branch" button.
  - Removed branches listed after active ones, with badge "Removed".
- Downloads: "Branch list with medal counts (CSV)", "Medal table (CSV)".

### BranchEditActivity: edit, remove, restore (`ui/branches/BranchEditActivity.java`, `layout/activity_branch_edit.xml`)
- Title "Add branch" / "Edit branch".
- **Faculty only.** Others get toast "Only Faculty can manage branches." and the screen finishes.
- Fields:
  - "Branch name" (hint "For example: Computer Engineering").
  - "Short code" (hint "For example: CE", caps, max 8).
- **"Save changes"** goes through `saveCarefully`. Toast "Branch added" / "Branch saved", then finish.
- **"Remove branch"** (Danger style, shown only for an active branch). It deactivates the branch; nothing is deleted.
  - Dialog (`ic_close`, red): "Remove X?\n\nIt will no longer be listed with the active branches or in the medal table, and new teams cannot register for it. Its existing registrations, fixtures and results are kept, not deleted, and you can restore the branch later." Buttons "Remove branch" / "Cancel".
  - Toast "Branch removed".
  - Refused while the branch still has an active Branch CR: "This branch still has an active Branch CR. Deactivate or reassign the Branch CR first."
- **"Restore branch"** (Soft style, shown only for a removed branch), with state text "This branch has been removed. Its registrations, fixtures and results are kept. Restore it to make it active again." Toast "Branch restored".

### BranchPageActivity (`ui/branches/BranchPageActivity.java`, `layout/activity_branch.xml`)
This is the Branch CR's dashboard.
- Page title: branch name.
- **Lavender summary card:**
  - "Approved entries: N"
  - "Waiting for approval" and "Rejected" counts, only for viewers allowed to see private data for this branch.
  - "Sports taking part in: N"
  - "Fixtures still to be decided: N"
  - "Final results: W won, D drawn, L lost"
  - "Medals: G gold, S silver, B bronze"
  - "This branch is deactivated." when it is.
- **"Register a team or participant"** button, shown when the branch is active and `canRegisterForBranch(currentUser, branchId)`: Faculty, Core, or this branch's CR.
  - Opens a "Register in" category chooser, then RegistrationEdit.
  - Coaches are not admitted here, because the check uses `currentUser`, not `userIn`.
- **"Medals"** list, hidden when empty. Each card → Standings.
- **"Teams and participants"** cards: logo or sport picture; badge shows status only for sensitive viewers.
  - Tap opens RegistrationEdit when the viewer may edit or set the logo; otherwise a summary message dialog.
  - Empty: "This branch has no registrations to show yet."
- **"Fixtures and results"** match cards → MatchDetail. Empty: "No fixtures involve this branch yet."
- Downloads: "Registrations (CSV)", "Fixtures and results (CSV)", "Medals (CSV)", "Branch report (PDF)".

### SportsActivity (`ui/sports/SportsActivity.java`)
- Title "Sports". Search box "Search sports".
- Rows: sport illustration, name, description, badge "N categories". Tap → Categories.
- **Faculty and Core only** (`canManageSports`):
  - Header "Tap a sport to see its categories. Long-press to edit or delete."
  - "Add sport" button → Catalogue.
  - Long-press opens options "Rename or describe" (`dialog_sport`: "Sport name", "Short description (optional)") or "Delete" (confirm "Delete X?").
- Default empty view: "Nothing here yet" / "Items will appear here once they are added."

### SportCatalogueActivity (`ui/sports/SportCatalogueActivity.java`)
- Title "Add a sport". **Faculty and Core only**; others get toast "Only Faculty and Cores can add sports.".
- Header: "Choose a sport. Its usual settings are loaded for you and can be changed for each category."
- Search "Search the catalogue". Template rows with badge "Added" when the sport already exists.
- Catalogue (`A:\sem5\MAD\app\src\main\assets\sport_templates.json`), with scoring engine:

| Sport | Engine |
|---|---|
| Cricket | CRICKET |
| Badminton | SETS |
| Table Tennis | SETS |
| Squash | SETS |
| Lawn Tennis | SETS |
| Volleyball | SETS |
| Football | SCORE |
| Basketball | SCORE |
| Tug of War | SETS |
| 8-Ball Pool | SETS |
| Carrom | SETS |
| Chess | RESULT |
| Athletics | TIMED |
| Swimming | TIMED |
| Custom sport | SCORE |

- Tapping a template: dialog (`ic_plus`) "Add X to the festival?" Buttons "Add X" / "Cancel".
- "Custom sport" opens a dialog asking for a name (hint "For example: Kabaddi") and description.
- Success: toast "Sport added. Now add its categories.", open Categories for the new sport, finish.

### CategoriesActivity (`ui/sports/CategoriesActivity.java`)
- Title: the sport name.
- Rows: title = category name. Subtitle "Team/Individual, N players / N to M players / 1 participant[\nRegister by date]". Badge League / Knockout / Race / Field event.
- "Add category" button when `canManageCategories(userIn(sport))`: Faculty, Core, or this sport's Coach.

### CategoryDetailActivity (`ui/sports/CategoryDetailActivity.java`, `layout/activity_category_detail.xml`)
- Page title: category name.
- Grey info card: "Registration deadline: …", then each template rule field shown as "Label: value".
- Three link cards:
  1. "Teams and participants" / "See who has registered" (`ill_medal`) → Registrations.
  2. Second card (`ill_trophy`):
     - Race with heats: "Heats and final".
     - Race without heats, or a throw: "Final and results" (subtitle "Schedule, entrants, results and positions") → Rounds.
     - Otherwise: "Fixtures and scores" / "Schedule, live scores and results" → Fixtures.
  3. Third card (`ill_board`) → Standings:
     - Race or throw: "Placings and medals" / "Result of the final".
     - Knockout: "Knockout rounds and medals" / "Who went through, round by round".
     - League: "Points table and medals" / "Standings from finalised results".
- Soft "Edit category settings" and Danger "Delete category" buttons, for `canManageCategories(userIn)`. Delete confirm: "Delete this category?"; toast "Category deleted".
- Downloads: "Registrations (CSV)", "Fixtures and scores (CSV)", "Standings and medals (CSV)".

### CategoryEditActivity (`ui/sports/CategoryEditActivity.java`, `RuleForm.java`, `layout/activity_category_edit.xml`)
- Title "Add category" / "Edit category". Faculty, Core, or the sport's Coach only; others get toast "Only Faculty, Cores and the Coach of this sport can change categories."
- Intro: "<Sport>. <template.source>".
- **"Start from" preset spinner** (new categories only): "My own category" plus the template presets (e.g. "Men's T10", "Men's Singles"). Choosing one rebuilds the rule form and suggests its name unless the user has typed their own.
- "Category name". "Registration deadline (long-press to clear)" uses the date picker.
- **"Rules for this category"** is a dynamic form (RuleForm):
  - Per field: a label (`Arena.Label`) plus a control. Number or text field; choice spinner (min 50dp); or toggle switch, which carries its own label.
  - Optional 12sp grey hint.
  - Fields show or hide based on other answers.
- Bottom "Save" uses `saveCarefully`; toast "Category saved".
- `tvRulesLocked` (yellow banner) exists in the layout but is never set by code. The repository refuses instead: "The rules of this category are locked because its matches have started. Only Faculty can change them now."

### RegistrationsActivity (`ui/registrations/RegistrationsActivity.java`)
- Title "Teams" or "Participants". Search "Search by branch or name".
- Status filter spinner ("All statuses", Pending, Approved, Rejected), shown only for staff, sport managers and Branch CRs.
- Rows:
  - Logo, or branch code in the circle.
  - Subtitle "N members" (team) or "Branch — Year N" (individual).
  - Badge = raw status (PENDING/APPROVED/REJECTED), only when the viewer may see private data for that branch.
- "Register a team" / "Register a participant" button for managers (`userIn`) and any Branch CR.
- Tap: RegistrationEdit if the viewer may edit or set the logo; otherwise a summary message ("Status:", "Team captain:", "Phone:", "Members").
- Download: "Registrations of this category (CSV)".

### RegistrationEditActivity (`ui/registrations/RegistrationEditActivity.java`, `layout/activity_registration_edit.xml`)
- Title "New registration" / "Registration".
- Hint line: "<Category>: Team, N players. Register by date".
- Status pill "Status: PENDING" (lavender badge).
- Fields:
  - "Branch" spinner. Branch CR: own branch only, disabled. Others: active branches plus the stored branch.
  - "Academic year" spinner: Year 1 to 4.
  - Team categories: "Team label (only if this branch enters a second team)" (hint "For example: Team B") and "Team members, one name per line".
  - Individual categories: "Participant name".
  - "Team captain or contact person".
  - "Contact phone (never shown to the public)".
  - "Team logo (optional)": 64dp lavender circle (default `ic_users`) and a Small "Choose a picture" button. Uses the image picker; images are scaled to max 512px.
- Buttons:
  - Soft "Approve" and "Reject": managers only, saved registrations only, hidden when already in that state. Toast "Registration approved/rejected".
  - Danger "Delete registration": saved and `canEditAll`. Confirm "Delete this registration?"
  - Bottom "Save": `canEditAll`. Toast "Registration saved".
- **Logo-only mode** (approved registration, Branch CR):
  - Banner: "This registration is approved, so only its logo can be changed here. Ask a Core or Faculty for any other change."
  - Fields are disabled. Choosing a logo saves immediately (toast "Logo updated").
- Not allowed at all: toast "You cannot change this registration." and finish.

### FixturesActivity (`ui/matches/FixturesActivity.java`)
- Title "Fixtures and scores". Search "Search team, sport, venue or round".
- Filter spinner: "All matches", Upcoming, Live, Paused, Completed, Postponed, "Final results", plus "Assigned to me" for Asoo Core only.
- "Add fixture" only when opened inside a category and `canManageFixtures(userIn)`.
- Download: "Fixtures and scores (CSV)".

### FixtureEditActivity (`ui/matches/FixtureEditActivity.java`)
- Title "Add fixture" / "Edit fixture".
- Fields:
  - "First team or participant" / "Second team or participant": approved registrations only; individuals listed as "Name (CODE)".
  - "Date" and "Time" pickers (defaults today and 16:00).
  - "Venue".
  - "Round or stage" (hint "For example: League Round 1, Semi-final").
  - "Asoo Core assigned to this match" ("Not assigned" plus Asoo Cores).
  - Cricket only: "CricHeroes match link (optional)" (hint "https://cricheroes.com/...") with help "Create the match in CricHeroes, copy its link and paste it here. The match screen then shows an Open Live Score button."
- "Save" → toast "Fixture saved".
- Guards:
  - Fewer than 2 approved registrations: toast "Approve at least two registrations before adding a fixture." and finish.
  - Non-managers get the repository's refusal as a toast when the Asoo list is loaded, and the screen finishes.

### MatchDetailActivity (`ui/matches/MatchDetailActivity.java`, `layout/activity_match_detail.xml`)
The whole screen is re-read after every change. Even a refused change triggers a redraw, so after a conflict the other person's latest score is shown.

**Everyone sees:**
- **Scoreboard** in a lavender card:
  - Status pill (outlined `bg_input`, 12sp bold primary).
  - Team A name (17sp bold), big score "A - B" (46sp bold, "- : -" when there is no score), team B name. Individuals get "\nBranch — Year".
  - Caption (13sp grey):
    - Sets: "Sets won (best of N)".
    - Cricket: "Runs. No innings entered yet" / "Runs. Target for the side batting second: N" / "Runs. Chasing N" / "X won by N wickets|runs" / "Scores level".
    - Result: "No result yet" / "Draw" / "X won".
    - Score: period name such as "Half 1 of 2" / "Extra time" / "Shoot-out", "Penalty shoot-out: a - b", plus the score note.
- **Provisional banner** when COMPLETED but not final: "Provisional result. It becomes official when Faculty or an authorised Core finalises it."
- **Breakdown** (`item_breakdown_row`):
  - Sets: title "Set by set" (or "Game by game"). Row "Set N" | "a - b (tb)" | winner short name or "In play" / "In play: 30-15".
  - Cricket: title "Innings". Row side | "runs/wkts" | "x.y overs".
- **Cricket:** "Open Live Score" button when a link exists. Note "Opens this match on CricHeroes. Scores there are not copied into this app." or "No CricHeroes link has been added to this fixture yet." Invalid link: "This fixture does not have a valid CricHeroes link."
- **"Match events":** rows with type and player | "minute'" | side. Scorers can tap a row to remove it (confirm "Remove this event?").
- **Grey details card:**
  - "Sport, Category", "Round:", "When:", "Venue:" ("to be announced" when empty).
  - Organisers only: "Scorer:" ("not assigned"), "Last updated: <time> by <name>".

**"Run this match" panel** (`canUpdateScore(userIn)` and not final):
- Status spinner plus a Small "Set status" button.
- **SETS panel:**
  - Line above the scores: "Set N" (· tennis points), "(must lead by 2)", "Set the status to Live to score set N.", or "The match is decided."
  - Two lavender cards with the short name, big points (52sp), Soft "−" and filled "+" (60dp tall, 26sp).
  - "+" adds a point; tennis is point-by-point via the repository.
  - "−" undoes a point. Hidden for point-by-point tennis. Message when nothing to undo: "There is no point to take back in this part of the match. To change an earlier one, use the correct button below."
  - Unusable buttons are disabled and faded to alpha 0.35.
  - **"Correct a set"** (or "Correct a game"): FormDialog with "Which set" spinner and number boxes for A/B, plus "Tie-break: A/B" when tie-breaks are on. With nothing scored: "Nothing has been scored yet."
- **SCORE panel** (football, basketball):
  - Hint "Set the status to Live to score with + and −." when not live.
  - Two cards with big scores and −/+ buttons. **Every tap saves at once; there is no Save button.**
  - "Period in play" spinner ("Not started", periods, "Extra time", "Shoot-out"); saves on selection.
  - **"Score details"** (hidden for UPCOMING and POSTPONED): FormDialog titled "Score details" with A/B score boxes. Knockout or no-draw categories add "Shoot-out: A/B". "Note (optional)" text. A 0-0 shoot-out is stored as none.
  - "Record a match event" when the rule `track_events` is on: "Side", "Kind of event" (Goal, Own goal, Yellow card, Red card, Foul, Substitution, Time-out, Other), "Minute of the match", "Player (optional)".
- **RESULT panel** (chess): "<A> won" (filled), "Draw" (Soft), "<B> won" (filled). Each saves as COMPLETED.
- **CRICKET panel:**
  - Text "Ball-by-ball scoring is done in CricHeroes. Enter the innings totals here so the result and the table are correct."
  - "Enter first innings" / "Enter second innings" open a FormDialog: "Batting side", "Runs", "Wickets lost", "Overs completed", "Balls of the over in progress (0 to 5)", "Extras (included in the runs)".

**Finalising and correction:**
- **"Finalise result"** (filled): `canFinaliseResults`, not final, COMPLETED and has a score.
  - Dialog (`ic_check`): "Finalise this result? Afterwards it can only be changed by reopening it with a recorded reason." Buttons "Finalise" / "Cancel".
- **"Change a final result"** panel (`canFinalise` and final):
  - "A final result is never changed silently. Give the reason; it is kept in the score history."
  - "Reason" field (hint "Required"), button "Reopen result for correction".

**Management and history:**
- **corePanel** (`canManageFixtures(userIn)`): Soft "Edit fixture details", Danger "Delete fixture" (confirm "Delete this fixture and its score history?", toast "Fixture deleted").
- **"Score history"** (`canViewScoreHistory`): white card with entries "yyyy-MM-dd HH:mm  Name\nACTION: old  ->  new\nReason: …". Empty: "No changes recorded yet."

### RoundsActivity: heats and finals (`ui/events/RoundsActivity.java`, `layout/activity_rounds.xml`)
- Title: category name.
- Header: "This race is run in heats. The best of each heat go through to the final." or "Everyone competes in one final."
- Rows via `Ui.roundRow(r, false)`. Empty: "Nothing scheduled yet" / "Heats and finals appear here as soon as they are scheduled."
- Add button "Add a heat or the final" (heats) or "Schedule the final". Shown when the viewer can manage and (heats are used, or there is no final yet).
- Soft "Create the final from the heats": manage, heats used, at least one heat, no final yet.
  - Dialog (`ic_check`): "Create the final from the heats? Everyone who qualified is entered, with the fastest in lane 1." Button "Create final". Toast "Final created".
- Download: "Results of every heat and final (CSV)".

### RoundEditActivity (`ui/events/RoundEditActivity.java`)
- Title "Schedule an event" / "Edit event".
- "Heat or final" spinner (only for a race run in heats). "Heat number" (hint "1, 2, 3 ...", shown only for a heat).
- Date and Time pickers, "Venue", "Asoo Core who enters the results".
- "Save" → toast "Saved".

### RoundDetailActivity (`ui/events/RoundDetailActivity.java`, `layout/activity_round_detail.xml`)
- **Header card:** status pill ("OFFICIAL" when final), title "Heat N" / "Final" at 30sp, caption "Sport, Category".
- **Provisional banner:** "Provisional results. They become official when Faculty or an authorised Core confirms them."
- **"Entrants":**
  - Hint: "Nobody has been entered yet." / "Tap an entrant to enter or correct a result." / "The best valid attempt counts." / "The fastest time wins."
  - Cards: position in the circle ("-" until known). Subtitle "Branch — Year\nLane N" or the attempt list "1: 12.45   2: foul". Badge: time, "12.45 m", or DQ/DNS/DNF, plus "\nQualified".
- **Entrant tap menu** (scorers or managers):
  - "Enter or correct the time": dialog "Lane N: Name", text "Time (12.34 or 1:02.35)". Bad input: "\"x\" is not a time. Write seconds such as 12.34, or minutes and seconds such as 1:02.35."
  - "Enter or correct an attempt" (throws): "Which attempt", "Distance in metres (12.45)", tick box "Foul: this attempt does not count". Bad input: "Enter the distance in metres, such as 12.45, or tick Foul."
  - "Disqualified, did not start, did not finish": a list of Result counts / Disqualified / Did not start / Did not finish.
  - "Remove from this event" (managers): confirm "Remove X from this event?"
- **Soft "Add an entrant"** (managers, not final): FormDialog "Add an entrant" with "Who" and "Lane" or "Throwing order" (defaults to the first free lane). If nobody is left: "Every approved registration of this category is already in this event. Approve more registrations first."
- **Details card:** "When:", "Venue:", "Scorer:" (organisers), rule lines (e.g. "Lanes: 8\nQualifying: first N of each heat, plus the N fastest of the rest", or "Attempts: N, then N more for the best N"), "Last updated:" (organisers).
- **"Run this event"** (scorers): status spinner and "Set status".
- **"Make results official"**: dialog "Make these results official? Afterwards they can only be changed by reopening them with a recorded reason." Button "Make official".
- **"Change official results"** panel: "Official results are never changed silently. Give the reason; it is kept in the history." "Reason", "Reopen results for correction".
- **corePanel:** Soft "Edit date, venue and scorer", Danger "Delete this event" (confirm "Delete this event with its entrants, results and history?", toast "Event deleted").
- **"Result history"** for staff.
- Download: "Results of this event (CSV)".

### StandingsActivity (`ui/standings/StandingsActivity.java`, `layout/activity_standings.xml`, `item_standing_row.xml`)
- Title "Standings". The category spinner at the top switches between every "Sport: Category".
- Note text, then a lavender medals card:
  - "This category awards no medals.", or
  - "Medals are decided when the results of the final are made official." / "…by the fixture named \"Final\"; bronze goes to the winner of a \"Third place\" fixture" / "…when every fixture of the league is final", or
  - "Gold: Name (CODE)\nSilver: …".
- **League:**
  - Note "League table. Only finalised results count.\n<legend>, Pts league points (win W, draw D, loss L)."
  - Heading row without a card, then a card per row: rank in primary bold, name (+ detail, max 2 lines), then columns.
  - Columns per engine:
    - SETS: P W L +/- Pts
    - CRICKET: P W L T Pts
    - RESULT: P W D L Pts
    - SCORE: P W D L +/- Pts
  - Pts is 14sp bold primary.
  - Empty: "No approved teams or participants yet."
- **Knockout:** note "Knockout. The winner of each fixture goes through to the next round." Bold 16sp section per round name, with cards subtitled "Went through: X" / "Level: no winner recorded" / date. Empty: "No fixtures have been scheduled yet."
- **Race or throw:** "Placings of the final." / "Official placings of the final." / "…provisional until … (status: X)." Entrant cards with the position circle. Empty: "The final has not been scheduled yet. Heats are listed under \"Heats and final\" on the category page." or "Nobody has been entered in the final yet."
- Download: "Standings and medals of this category (CSV)".

### MedalsActivity (`ui/standings/MedalsActivity.java`, `layout/activity_medals.xml`, `item_medal_row.xml`)
- Title "Medal table". Body: "Branches are ranked by gold medals, then silver, then bronze. Only official results count."
- G/S/B column headings, then rows: 40dp lavender rank circle, branch name and "N medals", and three 34dp gold/silver/bronze circles with white counts. Tap → BranchPage.
- "Medals won" cards: sport picture, name, "Branch\nSport, Category", badge Gold/Silver/Bronze. Tap → Standings.
- Empty: "No medals have been decided yet. They appear here as soon as a final result is made official."
- Downloads: "Medal table (CSV)", "Festival report (PDF)".

### Shared dialogs and components
- **`dialog_confirm.xml`**: white card with 22dp radius on a transparent window, 56dp circle icon (white tint), 15sp bold centred message, full-width filled positive button and Soft negative button.
- **`FormDialog`** (`ui/common/FormDialog.java`, `layout/dialog_form.xml`): AlertDialog with up to 2 spinners, 5 number boxes, 1 text box and a checkbox; buttons Save / Cancel.
- **Standard AlertDialog list pickers:** "Points table for", "Register in", the "Download" chooser, and user or sport options.
- **`activity_list.xml`** is the generic list screen: toolbar, optional header (Body), search field with `ic_search`, filter spinner, ListView with 10dp gaps, `view_empty`, and a bottom full-width "Add" button.

---

## 3. Design system

### Colour palette (`values/colors.xml`)

| Name | Hex | Use |
|---|---|---|
| primary | #4B35D9 | indigo brand: buttons, selected nav/tab, links, badges text |
| primary_soft | #E1E2FA | Soft/Small button background |
| lavender | #ECEBFB | soft cards, badges, avatar/initial circles |
| text_primary | #1B1B2B | main text, icon stroke |
| text_secondary | #6E6E80 | body, subtitles, unselected nav |
| text_hint | #B7B7C6 | hints, version text |
| surface | #FFFFFF | background, cards, toolbar, nav |
| surface_grey | #F4F4F8 | grey info cards |
| stroke | #E6E6EE | card/input borders, dividers, sheet handle |
| danger | #E0303B | Danger text, logout row, danger dialog circle |
| danger_soft | #FDE7E9 | Danger button background |
| teal_dark | #2FA7A6 | teal banner gradient start |
| medal_gold | #E3A917 | |
| medal_silver | #9EA7B5 | |
| medal_bronze | #C27C3D | |
| banner_background | #FFF3CD | sync and notice banners |
| banner_text | #664D03 | |
| white | #FFFFFFFF | |

Inline colours:
- Indigo gradient #4B35D9 → #8A6BF2; teal gradient #2FA7A6 → #7ADAD3 (angle 0, left to right).
- Banner tag text #D9FFFFFF (85% white); banner body text #E6FFFFFF (90% white).
- `dot_off` #D3D3DD; `dot_on` = text_primary. Dots are 7dp with 4dp gaps.
- Illustration palette: outline #1B1B2B, #4B35D9, #FFFFFF, #D9D6F8 (pale lavender), #F2B636 (amber), #F1F1F6, a little #E0303B.

**Theme:** light only (`values/themes.xml` parent `Theme.Material3.Light.NoActionBar`). `values-night` uses the same light theme. Edge-to-edge, with system-bar and IME insets applied as padding.

### Typography
- No custom font: system default (Roboto). Letter spacing is 0 and buttons are not all-caps.

| Element | Size and style |
|---|---|
| Page title (`Arena.PageTitle`) | 24sp bold text_primary |
| Section title (`Arena.SectionTitle`, also in-screen headings) | 18sp bold |
| Toolbar title | 18sp bold |
| Label (`Arena.Label`) | 14sp bold, margins 16 top / 8 bottom |
| Body (`Arena.Body`) | 14sp text_secondary, line spacing +4dp |
| Buttons | 15sp bold (Small 13sp) |
| Greeting | 20sp bold |
| Onboarding title | 22sp bold; text Body with +6dp line spacing |
| Row title | 15sp bold |
| Row subtitle | 12sp, +2dp line spacing |
| Badge | 11sp bold primary |
| Row action | 13sp bold |
| Tile title | 14sp bold |
| Tile subtitle | 12sp bold primary |
| Banner tag / title / text | 11sp bold / 18sp bold / 12sp |
| Scoreboard score | 46sp bold |
| Scoreboard team names | 17sp bold |
| Live points | 52sp bold |
| +/− button glyphs | 26sp |
| Round title | 30sp |
| Status pill | 12sp bold |
| Empty state | title 17sp bold, text 13sp |
| Settings row | label 14sp, value 13sp |
| More profile | name 16sp bold, role 13sp primary |
| Sync banner | 13sp |
| Notice banners | 12sp |
| Standings cells | 13sp; points 14sp bold primary |
| Dialog message | 15sp bold, centred |

### Shapes and cards (`drawable/bg_*.xml`)

| Drawable | Shape |
|---|---|
| `bg_card` | white, 1dp stroke #E6E6EE, 14dp radius (standard card) |
| `bg_card_soft` | lavender, 14dp (highlight cards, scoreboard, score panels) |
| `bg_card_grey` | #F4F4F8, 14dp (details and info) |
| `bg_badge` | lavender, 12dp (badges, row action pill, registration status) |
| `bg_banner` | #FFF3CD, 12dp (notice banners) |
| `bg_banner_indigo` / `bg_banner_teal` | gradients, 14dp |
| `bg_input` | white, 1dp stroke, 26dp radius (pill text fields; also the status pill on match/round) |
| `bg_spinner` | `bg_input` plus 20dp `ic_chevron_down` at end 16dp |
| `bg_dialog` | white, 22dp |
| `bg_sheet` | white, top corners 22dp |
| `bg_handle` | stroke colour, 3dp radius (40×5dp) |
| Circles | `bg_circle_primary`, `bg_circle_soft` (lavender), `bg_circle_danger`, `bg_medal_gold/silver/bronze` |

Spacing:
- Screen horizontal padding 20dp; section gaps 22dp; list item gap 10dp.
- Card padding 14dp (row) or 16 to 18dp (info cards).
- Tiles: 6dp margin, 2 per row; a single last tile is padded with a spacer.
- Row circle 46dp; tile illustration 68dp; link-card picture 52dp; banner picture 84dp.

### Buttons (`values/themes.xml`)
- `Widget.Arena.Button` (default MaterialButton): pill with 28dp corner, minHeight 56dp, filled primary with white text.
- `.Soft`: primary_soft background, primary text and icon.
- `.Danger`: danger_soft background, danger text.
- `.Small`: minHeight 44dp, 13sp, primary_soft and primary.
- Text links: 14sp bold primary TextViews (e.g. "Choose a different role", "Done").

### Inputs and other widgets
- `Widget.Arena.Input`: `bg_input`, padding 18/14, 15sp.
- `Widget.Arena.Spinner`: `bg_spinner`, padding 10/40, height 50dp.
- Toolbar: white, 18sp bold title, `ic_back` tinted text_primary.
- Bottom nav: white, elevation 0, 1dp top divider, `nav_item` selector (checked primary, else text_secondary), transparent active indicator.
- Tabs: primary full-width indicator, primary selected text, grey unselected text, no ripple.
- Chips: Material3 Filter chip, 13sp, single selection.
- Switches: SwitchCompat, 15sp bold label.

### Icons (`drawable/`, all 24dp outline vectors, stroke 1.8, round caps, stroke #1B1B2B, tinted at use)
- `ic_back`, `ic_check`, `ic_chevron`, `ic_chevron_down`, `ic_close`, `ic_discover`, `ic_download`, `ic_edit`, `ic_filter`, `ic_forward`, `ic_home`, `ic_info`, `ic_live`, `ic_login`, `ic_logout`, `ic_matches`, `ic_more`, `ic_plus`, `ic_result`, `ic_search`, `ic_shield`, `ic_slides`, `ic_table`, `ic_trophy`, `ic_users`.

### Illustrations (64dp flat vectors)
- Sports: `ill_athletics`, `ill_badminton`, `ill_basketball`, `ill_carrom`, `ill_chess`, `ill_cricket`, `ill_football`, `ill_lawn_tennis`, `ill_pool_8_ball`, `ill_squash`, `ill_swimming`, `ill_table_tennis`, `ill_tug_of_war`, `ill_volleyball`.
- Other: `ill_board`, `ill_medal` (fallback), `ill_trophy`, `ill_empty`, `ill_onboard_1/2/3`.
- The picture is chosen by sport-name keyword in `Ui.sportPicture`, testing more specific names first ("table tennis" before "tennis"; "basket"/"ball" last; otherwise `ill_medal`).
- Launcher: adaptive icon with PNG background and foreground (`mipmap-*`).

### Banner styles
1. **Status/notice banner:** #FFF3CD background, #664D03 text, 12sp, padding 12, 12dp radius. Used for Faculty setup status, the provisional result note, the registration logo-only note and the debug helper.
2. **Sync banner:** the same colours at full width with no radius, 13sp.
3. **Hero banners:** indigo or teal gradient, 14dp radius, 132dp tall, padding 18, white text plus an 84dp illustration.

---

## 4. Behaviour-encoding strings worth keeping (selection)

**Permission refusal pattern** (`AccessControl.require`): "Permission denied: A <Role> | A public visitor is not allowed to <action>."

**Sessions** (`auth/Session.java`):
- "You have been logged out because this account logged in somewhere else."
- "Your session expired because it was not used for a long time. Log in again."
- "You have been logged out because the password of this account was reset. Log in with the new password."
- Fallback: "You have been logged out. Log in again to continue."

**Login** (`data/AccountStore.java`, `cloud/Cloud.java`):
- "Wrong email or password."
- "Too many wrong passwords. This account is locked for about N more minute(s)."
- "This account has been deactivated. Contact the Faculty in charge."
- "This account is not registered as <Role>. Go back and choose the role you were given."
- "This sign-in is not an account of the festival yet. Ask Faculty to add it."
- "This account is not part of the festival on this device yet. Synchronise and try again."

**Sync notices** (`sync/SyncEngine.java`):
- "Your change to X was not saved because someone else changed it first. The latest version is now shown."
- "…was not saved: your account is not allowed to make it…"
- "Your unsent change to X was replaced by a newer version from another device."
- "Removing X did not go through: it had already been saved for everyone…"
- "A change to X made on another device clashes with a record on this device and is not shown here."
- From `cloud/Cloud.java`: "This device now uses the online festival. A copy of its earlier data was kept. Log in again with your online account."

**Conflicts:** "Someone else updated this match a moment ago. Your change was not saved. Check the latest score and try again." There are equivalents for edits and events.

**Scoring rules:**
- "Scores can only be entered while the match is Live. Its status is X: start or resume it first."
- "This result is final. It has to be reopened with a reason before the score can change."
- "Give a reason for reopening a final result."
- "Only a completed match with a score can be…"
- "An over has six balls, so the balls part is 0 to 5."
- "The same side cannot bat in two innings in a row."
- Events: "These results are official. Reopen them first.", "This race is full: there are N lanes…", "Enter attempt N first."

**Data integrity:**
- "This sport still has categories. Delete its categories first."
- "This category still has registrations or fixtures. Delete those first."
- "This registration already has fixtures, so it must stay approved. Delete its fixtures first."
- "The registration deadline (date) has passed. Extend the deadline in the category settings first."
- "This branch already has an active Branch CR. Deactivate or reassign that Branch CR first."
- "This is the only active Faculty account. Add another Faculty account first."
- "You cannot change your own role." / "…deactivate your own account." / "…remove your own account."
- "Give the branch a short code of 1 to 8 characters…"

**Cloud:** "No internet connection. Try again when you are…", "An online account with this email already exists.", "Only Faculty can upload the festival."

**Privacy wording in the UI:** "Contact phone (never shown to the public)"; the admin log says "Passwords are never recorded."

**Formats:**
- Timestamps `yyyy-MM-dd HH:mm`; dates `yyyy-MM-dd`; times `HH:mm` (`util/DateUtil.java`).
- Branch line "Branch — Year N"; team short name "CE Y3"; score "A - B"; no score "- : -".
- Export file names such as "Medal_Table.csv", "All_Registrations.csv", "Branches.csv", plus per-branch and per-category names from `Csv.fileName`.

---

## 5. Debug-only (not in release builds)
Sources live in `debug/`; `A:\sem5\MAD\app\src\release\` has empty twins.

- **`debug/java/in/flavium/arena/ui/admin/SelfTestActivity.java`** ("Permission self-test")
  - Declared only in `debug/AndroidManifest.xml`.
  - Listed in More → Settings via `DevTools.moreLinks()`.
  - Runs `debug/java/in/flavium/arena/auth/PermissionSelfTest.java` on a background thread. The header shows "Running the checks...", then "N of M checks passed…". Rows have PASS/FAIL badges. It uses a temporary copy of the sample data.
- **`debug/java/in/flavium/arena/ui/common/DevTools.java`**: the development login helper in LoginActivity's `panelDev` slot (`debug/res/layout/panel_dev_login.xml`).
  - Yellow banner "Debug build: a development account is available for testing." and a Small button "Fill in the development account".
  - The button creates or repairs the dev account with a password generated per process, then fills the form.
  - Shown only when `seed_dev_data` is true and a dev account exists for that role. There is no Faculty dev account.
- **`debug/java/in/flavium/arena/data/DevData.java`**: sample data.
  - Dev accounts core@, asoo@ and captain@flavium.test.
  - Branches CE, IT, ME, EXTC, CIVIL; the captain belongs to Computer Engineering.
  - Sample sports, teams and fixtures.
- **`debug/res/values/config.xml`**:
  - `faculty_email` = faculty@flavium.test (release value: `values/config.xml`).
  - `seed_dev_data` = true (release: false).
  - `firebase_emulator_host` (empty).
- **`debug/java/in/flavium/arena/cloud/LocalServers.java`**: Firebase emulator support. `debug/AndroidManifest.xml` also sets `usesCleartextTraffic="true"`.

---

## Noteworthy quirks to decide on in Flutter
- The login cards are laid out Faculty, Core, Asoo Core, Coach, Branch CR, but `Role.ALL` orders them Faculty, Core, Coach, Asoo Core, Branch CR.
- The `tvRulesLocked` banner in `activity_category_edit.xml` is never used. `RuleForm.setEnabled` is never called.
- FixtureEdit and RoundEdit have no on-resume permission check and do not use `saveCarefully`.
- BranchPage's register button uses `currentUser`, not `userIn`, so a Coach cannot register from a branch page.
- The Upcoming tab includes completed-but-not-finalised and postponed matches. The empty-state text says results appear "once a Core has finalised them".
- Status badges show raw uppercase values (UPCOMING, LIVE, PENDING, …). Finalised matches show "FINAL" and finalised rounds "OFFICIAL".