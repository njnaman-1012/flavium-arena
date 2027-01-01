package in.flavium.arena.data;

import android.database.sqlite.SQLiteDatabase;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import in.flavium.arena.auth.AccessControl;
import in.flavium.arena.imports.ImportOptions;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.imports.ImportTable;
import in.flavium.arena.imports.ImportValues;
import in.flavium.arena.imports.NameMatcher;
import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;
import in.flavium.arena.model.Match;
import in.flavium.arena.model.Registration;
import in.flavium.arena.model.Sport;
import in.flavium.arena.model.SportTemplate;
import in.flavium.arena.model.User;

/**
 * Registrations and fixtures from an Excel or CSV file. SqliteArenaRepository hands these
 * calls on.
 *
 * How the rules stay the same as for manual entry: every row is saved with the very
 * methods the forms use, saveRegistration and saveFixture, inside one transaction. A
 * preview takes that transaction back at the end. The rows are therefore checked against
 * each other too (a category that becomes full half-way, for example). A row with a
 * problem is skipped and reported; the other rows are stored together.
 *
 * Sports, categories, branches and teams are recognised by NameMatcher, which allows for
 * different ways of writing a name. Where a name is unknown or could mean two things the
 * report lists it, the person chooses, and the file is checked again with that choice.
 *
 * The changes are noticed by the same triggers as every other change, so they are sent
 * to the other devices in the usual way.
 */
final class ImportStore extends Store {

    ImportStore(SqliteArenaRepository repo, DbHelper helper) {
        super(repo, helper);
    }

    /** What one run needs to remember between the rows of a file. */
    private static final class Run {
        User actor;
        ImportOptions options;
        ImportReport report;
        List<Sport> sports;
        final Map<String, List<Category>> categories = new HashMap<>();
        List<Branch> branches;
        boolean branchesHaveYears;
        /** What each name was recognised as, by ImportReport.Name.key; null for open ones. */
        final Map<String, Object> meanings = new HashMap<>();
        final Map<String, ImportReport.Name> names = new LinkedHashMap<>();
        /** What was registered or scheduled before this import, by category id. */
        final Map<String, List<Registration>> registrations = new HashMap<>();
        final Map<String, List<Match>> matches = new HashMap<>();
        /** The rows accepted so far: what they are about, and {row number, their details}. */
        final Map<String, String[]> seen = new HashMap<>();
    }

    private interface RowImport {
        void run(Run run, ImportTable.Row in, ImportReport.Row out);
    }

    ImportReport importRegistrations(User actor, String csv, ImportOptions options) {
        return run(actor, ImportReport.Kind.REGISTRATIONS, csv,
                ImportTable.REGISTRATION_COLUMNS, options,
                options.approve ? "approved" : "pending", this::registration);
    }

    ImportReport importFixtures(User actor, String csv, ImportOptions options) {
        return run(actor, ImportReport.Kind.FIXTURES, csv, ImportTable.FIXTURE_COLUMNS, options,
                "", this::fixture);
    }

    private ImportReport run(User actorArg, ImportReport.Kind kind, String csv,
                             String[] columns, ImportOptions options, String status,
                             RowImport each) {
        User actor = repo.trusted(actorArg);
        AccessControl.require(AccessControl.canImportCsv(actor), actor,
                "import a file");
        ImportTable table = new ImportTable(csv, columns);

        Run run = new Run();
        run.actor = actorArg;
        run.options = options;
        run.report = new ImportReport(kind);
        ImportReport report = run.report;
        report.headings = table.headings;
        if (!table.ignoredColumns.isEmpty()) {
            report.notes.add("Columns that are not used: "
                    + android.text.TextUtils.join(", ", table.ignoredColumns) + ".");
        }

        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try {
            run.sports = repo.getSports();
            run.branches = repo.getBranches();
            for (Branch b : run.branches) {
                run.branchesHaveYears |= b.yearInName() != 0;
            }
            for (ImportTable.Row in : table.rows) {
                ImportReport.Row out = new ImportReport.Row();
                out.number = in.number;
                out.title = "Row " + in.number;
                out.cells = in.cells();
                report.rows.add(out);
                if (in.hasExtraCells()) {
                    // The values have moved to the wrong columns: do not read anything into
                    // them, and do not ask about names that are none.
                    out.error("There are more values than columns. A value that contains a "
                            + "comma must be in quotes.");
                    continue;
                }
                each.run(run, in, out);
            }
            report.names.addAll(run.names.values());
            int added = report.count(ImportReport.State.NEW);
            boolean asSeen = options.seen == null || options.seen.equals(report.fingerprint());
            if (options.save && asSeen) {
                if (added > 0) {
                    int skipped = report.count(ImportReport.State.DUPLICATE);
                    int wrong = report.count(ImportReport.State.ERROR);
                    DbHelper.writeAdminAudit(db, actor.id, actor.name, "CSV_IMPORT",
                            report.amount(added) + " imported"
                                    + (status.isEmpty() ? "" : " as " + status)
                                    + (skipped == 0 ? "" : ", " + skipped
                                    + (skipped == 1 ? " duplicate" : " duplicates")
                                    + " skipped")
                                    + (wrong == 0 ? "" : ", " + wrong
                                    + (wrong == 1 ? " row" : " rows")
                                    + " with a problem skipped")
                                    + (options.evenIfLate && report.lateRows() > 0
                                    ? ", including entries after the deadline" : ""));
                }
                db.setTransactionSuccessful();
                report.saved = true;
            }
        } finally {
            db.endTransaction();
        }
        return report;
    }

    // =====================================================================
    // One registration
    // =====================================================================

    private void registration(Run run, ImportTable.Row in, ImportReport.Row out) {
        Registration r = new Registration();
        r.teamLabel = in.get(ImportTable.TEAM_LABEL);
        r.name = in.get(ImportTable.NAME);
        r.contactName = in.get(ImportTable.CONTACT);
        r.contactPhone = in.get(ImportTable.PHONE);
        r.members = in.get(ImportTable.MEMBERS).replaceAll("\\s*[;|/\\n]\\s*", "\n");
        if (r.contactPhone.isEmpty() && ImportValues.isPhone(r.contactName)) {
            r.contactPhone = r.contactName;   // a column "Contact" with phone numbers
            r.contactName = "";
        }

        Category category = category(run, in, out, membersIn(r.members));
        String branchText = in.get(ImportTable.BRANCH_CODE);
        int cellYear = ImportValues.year(in.get(ImportTable.YEAR));
        Branch branch = branch(run, branchText, cellYear, ImportTable.BRANCH_CODE, in, out);
        int year = year(branch, branchText, in.get(ImportTable.YEAR), out);
        r.year = year;
        if (ImportValues.isDamagedNumber(r.contactPhone)) {
            out.error("Excel has shortened the contact phone to " + r.contactPhone + ". Format "
                    + "that column as Text in Excel and enter the number again.");
        }

        boolean team = category != null && category.isTeam();
        String name = team && branch != null
                ? Registration.teamName(branch.name, year, r.teamLabel) : r.name;
        if (!name.isEmpty()) {
            out.title = name;
        }
        if (!team && branch != null) {
            out.detail += "\n" + Registration.branchLine(branch.name, year);
        }
        if (category == null) {
            return;
        }
        r.categoryId = category.id;

        // The rules of the category that concern this row alone are looked at even when
        // something else is wrong, so that all its problems are listed at once.
        if (!team && r.name.isEmpty()) {
            out.error("Participant name is required.");
        }
        List<String> problems = new ArrayList<>();
        problem(problems, () -> RegistrationStore.tidyMembers(category, r.members));

        if (branch != null && year != 0 && !name.isEmpty()) {
            r.branchId = branch.id;
            if (isDuplicateRegistration(run, out, category, r)) {
                return;
            }
        }
        for (String problem : problems) {
            out.error(problem);
        }
        if (out.state == ImportReport.State.ERROR) {
            return;
        }
        if (RegistrationStore.isLate(category)) {
            out.late = true;
            if (!run.options.evenIfLate) {
                out.error("The registration deadline (" + category.deadline + ") has passed. "
                        + "Tick \"Import anyway\" to accept it all the same.");
                return;
            }
            out.messages.add("After the registration deadline (" + category.deadline + ").");
        }

        String id;
        try {
            id = repo.saveRegistration(run.actor, r, run.options.evenIfLate);
        } catch (ValidationException e) {
            out.error(e.getMessage());
            return;
        }
        // Nothing is caught here: a row must never be stored with only half of its changes.
        if (run.options.approve) {
            repo.setRegistrationStatus(run.actor, id, Registration.STATUS_APPROVED);
        }
        run.seen.put(identity(category, r),
                new String[]{String.valueOf(in.number), details(r)});
        if (team && !r.name.isEmpty()
                && !NameMatcher.squash(r.name).equals(NameMatcher.squash(name))
                && !NameMatcher.squash(r.name).equals(NameMatcher.squash(branchText))) {
            out.messages.add("Teams are named after their branch and year, so \"" + r.name
                    + "\" is not used.");
        } else if (!team && !(r.members.trim().isEmpty() && r.teamLabel.isEmpty())) {
            out.messages.add("Members and Team label are not used in an individual category.");
        }
    }

    private static int membersIn(String members) {
        int count = 0;
        for (String member : members.split("[\\n,]")) {
            count += member.trim().isEmpty() ? 0 : 1;
        }
        return count;
    }

    /**
     * The academic year of a row. A branch such as "Computer Science 2nd Year" already
     * says it, and so may the text in the file ("ME 2nd"). The cell may then be empty;
     * when it is filled in, it has to agree.
     */
    private static int year(Branch branch, String branchText, String cell,
                            ImportReport.Row out) {
        int year = ImportValues.year(cell);
        if (branch == null) {
            return year;   // the missing branch is the error
        }
        int known = branch.yearInName();
        if (known == 0 && !ImportValues.key(branchText).equals(ImportValues.key(branch.name))
                && !ImportValues.key(branchText).equals(ImportValues.key(branch.code))) {
            known = NameMatcher.yearIn(branchText);
        }
        if (cell.isEmpty() && known != 0) {
            return known;
        }
        if (year == 0) {
            out.error("Academic year must be 1, 2, 3 or 4" + butGot(cell) + ".");
        } else if (known != 0 && year != known) {
            out.error("Academic year is " + year + ", but the branch " + branch.code + " is "
                    + (branch.yearInName() != 0 ? branch.name : "written as \"" + branchText
                    + "\"") + ". Correct one of them, or leave Academic year empty.");
        }
        return year;
    }

    /**
     * The same team is the same branch, year and label in a category; the same
     * participant is the same name, branch and year. An entry that is already there is
     * left exactly as it is.
     */
    private boolean isDuplicateRegistration(Run run, ImportReport.Row out, Category category,
                                            Registration r) {
        String identity = identity(category, r);
        String details = details(r);
        List<Registration> existing = registrationsOf(run, category);

        // An earlier row of the file is looked at first: two different entries for one
        // team are a mistake in the file.
        String[] earlier = run.seen.get(identity);
        if (earlier != null && !earlier[1].equals(details)) {
            out.error("Row " + earlier[0] + " is the same " + (category.isTeam() ? "team"
                    : "participant") + " with different details. Keep one of them"
                    + (category.isTeam() ? ", or give this team its own label." : "."));
            return true;
        }
        if (earlier != null && out.state != ImportReport.State.ERROR) {
            out.duplicate("Same as row " + earlier[0] + ".");
            return true;
        }
        for (Registration stored : existing) {
            if (out.state != ImportReport.State.ERROR && identity(category, stored).equals(identity)) {
                out.duplicate("Already registered (" + stored.status.toLowerCase() + ")."
                        + (details(stored).equals(details) ? "" : " The details in the file "
                        + "are different; they are not applied."));
                return true;
            }
        }
        return false;
    }

    private static String identity(Category category, Registration r) {
        return category.id + "|" + r.branchId + "|" + r.year + "|"
                + (category.isTeam() ? label(r.teamLabel) : NameMatcher.squash(r.name));
    }

    /** "Team B", "team-b" and "B" are the same label. */
    private static String label(String text) {
        String label = NameMatcher.squash(text);
        return label.length() > 4 && label.startsWith("team") ? label.substring(4) : label;
    }

    private List<Registration> registrationsOf(Run run, Category category) {
        if (!run.registrations.containsKey(category.id)) {
            run.registrations.put(category.id, repo.getRegistrations(run.actor, category.id));
        }
        return run.registrations.get(category.id);
    }

    private static String details(Registration r) {
        StringBuilder members = new StringBuilder();
        for (String member : r.members.split("[\\n,]")) {
            if (!member.trim().isEmpty()) {
                members.append(ImportValues.key(member)).append(";");
            }
        }
        return ImportValues.key(r.contactName) + "|" + r.contactPhone.replaceAll("[^\\d]", "")
                + "|" + members;
    }

    // =====================================================================
    // One fixture
    // =====================================================================

    private void fixture(Run run, ImportTable.Row in, ImportReport.Row out) {
        Category category = category(run, in, out, 0);
        if (category != null && (SportTemplate.ENGINE_TIMED.equals(category.engine)
                || SportTemplate.ENGINE_MEASURED.equals(category.engine))) {
            out.error("This category is played in heats and finals, not in fixtures. Set it "
                    + "up in the app under \"Heats and final\".");
            return;
        }

        Match match = new Match();
        match.round = in.get(ImportTable.ROUND);
        match.venue = in.get(ImportTable.VENUE);
        match.date = ImportValues.matchDate(in.get(ImportTable.DATE));
        String time = in.get(ImportTable.TIME);
        match.time = time.isEmpty() ? ImportValues.timeBehindDate(in.get(ImportTable.DATE))
                : ImportValues.time(time);
        if (match.round.isEmpty()) {
            out.error("Round or stage is required.");
        }
        if (match.date == null) {
            out.error("Date must look like 31-01-2027, 31 Jan 2027 or 2027-01-31 (the day "
                    + "before the month), or TBD"
                    + butGot(in.get(ImportTable.DATE)) + ".");
        }
        if (match.time == null) {
            out.error("Time must look like 16:30 or 4:30 PM" + butGot(time) + ".");
        } else if (ImportValues.isOddlyEarly(time, match.time)) {
            out.messages.add("Check the time: " + match.time + " is early in the morning. For "
                    + "the afternoon write PM.");
        }
        String email = in.get(ImportTable.ASOO_EMAIL);
        if (!email.isEmpty()) {
            for (User asoo : repo.getAsooCores(run.actor)) {
                if (email.equalsIgnoreCase(asoo.email)
                        || match.assignedTo == null
                        && ImportValues.key(email).equals(ImportValues.key(asoo.name))) {
                    match.assignedTo = asoo.id;
                }
            }
            if (match.assignedTo == null) {
                out.error("There is no active Asoo Core with the email " + email + ".");
            }
        }

        Registration a = side(run, category, in.get(ImportTable.BRANCH_A),
                in.get(ImportTable.LABEL_A), "A", in, out);
        Registration b = side(run, category, in.get(ImportTable.BRANCH_B),
                in.get(ImportTable.LABEL_B), "B", in, out);
        if (a != null && b != null) {
            out.title = a.name + " vs " + b.name;
        }
        if (category == null || a == null || b == null || match.round.isEmpty()) {
            return;
        }
        match.categoryId = category.id;
        match.teamAId = a.id;
        match.teamBId = b.id;
        if (a.id.equals(b.id)) {
            out.error("A team cannot play against itself.");
            return;
        }
        if (match.date != null) {
            out.detail += ", " + match.round + "\n" + match.date
                    + (match.time == null || match.time.isEmpty() ? "" : " at " + match.time)
                    + (match.venue.isEmpty() ? "" : ", " + match.venue);
        }
        if (out.state == ImportReport.State.ERROR || isDuplicateFixture(run, out, match)) {
            return;
        }
        try {
            repo.saveFixture(run.actor, match);
            run.seen.put(identity(match), new String[]{String.valueOf(in.number),
                    details(match)});
        } catch (ValidationException e) {
            out.error(e.getMessage());
        }
    }

    /**
     * The same fixture is the same two sides in the same round of a category, whichever
     * is named first. The date is left out on purpose: a match that was moved to another
     * day after the first import must not be added again by a second one.
     */
    private boolean isDuplicateFixture(Run run, ImportReport.Row out, Match match) {
        String identity = identity(match);
        String details = details(match);
        String[] earlier = run.seen.get(identity);
        if (earlier != null) {
            if (earlier[1].equals(details)) {
                out.duplicate("Same as row " + earlier[0] + ".");
            } else {
                out.error("Row " + earlier[0] + " already has these two sides in this round. "
                        + "If they meet twice, name the rounds differently, for example "
                        + "\"" + match.round + ", leg 2\".");
            }
            return true;
        }
        if (!run.matches.containsKey(match.categoryId)) {
            run.matches.put(match.categoryId, repo.getMatches(match.categoryId));
        }
        for (Match stored : run.matches.get(match.categoryId)) {
            if (identity(stored).equals(identity)) {
                boolean moved = !match.date.equals(stored.date)
                        || !match.time.equals(stored.time);
                out.duplicate("Already scheduled for " + stored.date
                        + (stored.time.isEmpty() ? "" : " at " + stored.time) + "."
                        + (moved ? " The new date or time is not applied: edit the fixture "
                        + "in the app." : ""));
                return true;
            }
        }
        return false;
    }

    private static String details(Match m) {
        return m.date + "|" + m.time + "|" + ImportValues.key(m.venue) + "|" + m.assignedTo;
    }

    private static String identity(Match m) {
        boolean inOrder = m.teamAId.compareTo(m.teamBId) < 0;
        return m.categoryId + "|" + NameMatcher.squash(m.round) + "|"
                + (inOrder ? m.teamAId : m.teamBId) + "|" + (inOrder ? m.teamBId : m.teamAId);
    }

    /**
     * Finds the approved registration that a branch and a label stand for. The file has no
     * column for the year, so when a branch has several teams in the category the label
     * names the year as well: "Year 3" or "Year 3 Team B". In an individual category the
     * label is the participant's name. What is not clear is asked.
     */
    private Registration side(Run run, Category category, String code, String label,
                              String letter, ImportTable.Row in, ImportReport.Row out) {
        String[] yearAndLabel = ImportValues.yearAndLabel(label);
        Branch branch = branch(run, code, yearAndLabel == null ? 0
                : Integer.parseInt(yearAndLabel[0]), "Branch " + letter + " code", in, out);
        if (category == null || branch == null) {
            return null;
        }
        if (!category.isTeam() && label.isEmpty()) {
            out.error("Write the participant's name in Team label " + letter + ".");
            return null;
        }
        List<Registration> ofBranch = new ArrayList<>();
        List<Registration> approved = new ArrayList<>();
        for (Registration r : registrationsOf(run, category)) {
            if (branch.id.equals(r.branchId)) {
                ofBranch.add(r);
                if (r.isApproved()) {
                    approved.add(r);
                }
            }
        }
        String who = "Side " + letter + ": " + branch.code
                + (label.isEmpty() ? "" : " \"" + label + "\"");
        if (ofBranch.isEmpty()) {
            out.error(who + " is not registered in this category.");
            return null;
        }

        // A name may carry the branch too, such as "ME 2nd" for a branch without years.
        int year = branch.yearInName() == 0 ? NameMatcher.yearIn(code) : 0;
        List<Registration> found = new ArrayList<>();
        for (Registration r : ofBranch) {
            boolean same = category.isTeam() ? label(r.teamLabel).equals(label(label))
                    : NameMatcher.squash(r.name).equals(NameMatcher.squash(label));
            if (same && (year == 0 || r.year == year)) {
                found.add(r);
            }
        }
        if (found.isEmpty() && category.isTeam() && yearAndLabel != null) {
            for (Registration r : ofBranch) {
                if (r.year == Integer.parseInt(yearAndLabel[0])
                        && label(r.teamLabel).equals(label(yearAndLabel[1]))) {
                    found.add(r);
                }
            }
        }
        if (found.isEmpty() && !label.isEmpty()) {
            found.addAll(NameMatcher.entry(label, ofBranch,
                    r -> category.isTeam() ? r.teamLabel : r.name).candidates);
            if (found.size() == 1) {
                // Only similar, for example the first name alone: that is for a person to say.
                return entry(run, category, branch, label, found, approved, ofBranch, who,
                        in, out);
            }
        }
        if (found.isEmpty() && label.isEmpty() && ofBranch.size() == 1) {
            found.add(ofBranch.get(0));
            out.messages.add("Side " + letter + ": the only team of " + branch.code + " is "
                    + found.get(0).name + ".");
        }
        if (found.size() == 1) {
            if (found.get(0).isApproved()) {
                return found.get(0);
            }
            out.error("Side " + letter + ": " + found.get(0).name + " is not approved yet.");
            return null;
        }
        return entry(run, category, branch, label, found, approved, ofBranch, who, in, out);
    }

    /** A side that is not clear: the person's choice, or an error and a question. */
    private Registration entry(Run run, Category category, Branch branch, String label,
                               List<Registration> possible, List<Registration> approved,
                               List<Registration> ofBranch, String who, ImportTable.Row in, ImportReport.Row out) {
        List<Registration> first = new ArrayList<>(possible);
        first.retainAll(approved);
        List<Registration> nearest = NameMatcher.nearestFirst(label, approved,
                r -> category.isTeam() ? r.teamLabel : r.name);
        // Someone who is simply not registered is an error, not a question: nobody in the
        // list would be the right answer.
        boolean ask = !first.isEmpty() || !approved.isEmpty() && (label.isEmpty()
                || NameMatcher.isSimilar(label, category.isTeam() ? nearest.get(0).teamLabel
                : nearest.get(0).name));
        if (ask) {
            Registration chosen = meaning(run, ImportReport.NameKind.ENTRY, category.id + "|"
                            + branch.id + "|" + ImportValues.key(label),
                    (branch.code + " " + label).trim(), category.name, in, null, first, nearest, r -> r.id, r -> r.name);
            if (chosen != null) {
                return chosen;
            }
        }
        out.error(first.size() > 1
                ? who + " could be " + names(first) + CHOOSE
                : who + " is not registered in this category. This branch has "
                + names(approved.isEmpty() ? ofBranch : nearest)
                + (approved.isEmpty() ? ", not approved yet." : ask ? CHOOSE : "."));
        return null;
    }

    private static String names(List<Registration> list) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < list.size() && i < 5; i++) {
            text.append(i == 0 ? "" : ", ").append(list.get(i).name);
        }
        return text + (list.size() > 5 ? " and others" : "");
    }

    // =====================================================================
    // Sports, categories and branches: looked up, never created
    // =====================================================================

    private static final String CHOOSE = ". Choose the right one in the app, or correct the "
            + "file.";

    /**
     * What a name in the file stands for: the person's choice, else what was recognised,
     * else null. Every name that is not written as in the app is added to the report.
     *
     * "found" is what was recognised (or null), "possible" what it could be, and "all"
     * everything that may be chosen, the nearest first.
     */
    private static <T> T meaning(Run run, ImportReport.NameKind kind, String key,
                                 String written, String place, ImportTable.Row in, T found,
                                 List<T> possible, List<T> all, NameMatcher.Names<T> id,
                                 NameMatcher.Names<T> label) {
        String nameKey = kind + "|" + key;
        ImportReport.Name name = run.names.get(nameKey);
        if (name == null) {
            name = new ImportReport.Name();
            name.kind = kind;
            name.key = nameKey;
            name.written = written;
            name.place = place;
            name.possible = possible.size();
            run.names.put(nameKey, name);
            List<T> options = new ArrayList<>(possible);
            for (T item : all) {
                if (!options.contains(item)) {
                    options.add(item);
                }
            }
            String choice = run.options.choices.get(nameKey);
            T meaning = found;
            for (T item : options) {
                name.options.add(new ImportReport.Option(id.of(item), label.of(item)));
                if (id.of(item).equals(choice)) {
                    meaning = item;
                    name.chosen = true;
                }
            }
            name.meaning = meaning == null ? null : label.of(meaning);
            run.meanings.put(nameKey, meaning);
        }
        return known(run, nameKey, in);
    }

    /** What a name of an earlier row was found to mean. The row is counted for it. */
    @SuppressWarnings("unchecked")
    private static <T> T known(Run run, String nameKey, ImportTable.Row in) {
        ImportReport.Name name = run.names.get(nameKey);
        if (name.lastRow != in.number) {
            name.rows++;
            name.lastRow = in.number;
        }
        return (T) run.meanings.get(nameKey);
    }

    private Category category(Run run, ImportTable.Row in, ImportReport.Row out, int members) {
        String sportText = in.get(ImportTable.SPORT);
        String categoryText = in.get(ImportTable.CATEGORY);
        out.detail = sportText + (categoryText.isEmpty() ? "" : ", " + categoryText);
        if (categoryText.isEmpty()) {
            out.error("Category is required.");
        }
        if (sportText.isEmpty()) {
            out.error("Sport is required.");
            return null;
        }
        Sport sport = null;
        for (Sport s : run.sports) {
            if (ImportValues.key(s.name).equals(ImportValues.key(sportText))) {
                sport = s;
            }
        }
        if (sport == null) {
            // Names are compared once for each way of writing, not for every row.
            String key = ImportReport.NameKind.SPORT + "|" + ImportValues.key(sportText);
            if (run.names.containsKey(key)) {
                sport = known(run, key, in);
            } else {
                NameMatcher.Result<Sport> found = NameMatcher.sport(sportText, run.sports,
                        s -> s.name);
                sport = meaning(run, ImportReport.NameKind.SPORT, ImportValues.key(sportText),
                        sportText, "", in, found.match, found.candidates,
                        NameMatcher.nearestFirst(sportText, run.sports, s -> s.name),
                        s -> s.id, s -> s.name);
                run.names.get(key).problem = found.candidates.size() > 1
                        ? "\"" + sportText + "\" could be "
                        + list(found.candidates, s -> s.name) + CHOOSE
                        : "There is no sport called \"" + sportText + "\"" + CHOOSE;
            }
            if (sport == null) {
                out.error(run.names.get(key).problem);
                return null;
            }
        }
        out.detail = sport.name + (categoryText.isEmpty() ? "" : ", " + categoryText);
        if (categoryText.isEmpty()) {
            return null;
        }
        if (!run.categories.containsKey(sport.id)) {
            run.categories.put(sport.id, repo.getCategories(sport.id));
        }
        List<Category> categories = run.categories.get(sport.id);
        Category category = null;
        for (Category c : categories) {
            if (ImportValues.key(c.name).equals(ImportValues.key(categoryText))) {
                category = c;
            }
        }
        if (category == null) {
            String place = sport.id + "|" + ImportValues.key(categoryText);
            String key = ImportReport.NameKind.CATEGORY + "|" + place;
            if (run.names.containsKey(key)) {
                category = known(run, key, in);
            } else {
                NameMatcher.Result<Category> found = NameMatcher.category(categoryText,
                        categories);
                category = meaning(run, ImportReport.NameKind.CATEGORY, place, categoryText,
                        sport.name, in, found.match, found.candidates,
                        NameMatcher.nearestFirst(categoryText, categories, c -> c.name),
                        c -> c.id, c -> c.name);
                run.names.get(key).problem = found.candidates.size() > 1
                        ? "\"" + categoryText + "\" could be "
                        + list(found.candidates, c -> c.name) + CHOOSE
                        : sport.name + " has no category called \"" + categoryText + "\""
                        + CHOOSE;
            }
            ImportReport.Name name = run.names.get(key);
            name.sportId = sport.id;
            if (members > 0) {
                name.fewest = name.fewest == 0 ? members : Math.min(name.fewest, members);
                name.most = Math.max(name.most, members);
            }
            if (category == null) {
                out.error(name.problem);
                return null;
            }
        }
        out.detail = sport.name + ", " + category.name;
        return category;
    }

    /**
     * The branch that a code or a name stands for. "year" is the year the row gives in
     * another column; with it, "CS" alone can mean Computer Science 2nd Year.
     */
    private static Branch branch(Run run, String text, int year, String column,
                                 ImportTable.Row in, ImportReport.Row out) {
        if (text.isEmpty()) {
            out.error(column + " is required.");
            return null;
        }
        boolean yearCounts = run.branchesHaveYears && year != 0
                && NameMatcher.yearIn(text) == 0;
        String key = ImportValues.key(text) + (yearCounts ? "|" + year : "");
        String nameKey = ImportReport.NameKind.BRANCH + "|" + key;
        // The branches are compared once for each way of writing, not for every row.
        if (run.names.containsKey(nameKey)) {
            Branch known = known(run, nameKey, in);
            if (known == null) {
                out.error(run.names.get(nameKey).problem);
            }
            return known;
        }
        if (run.meanings.containsKey(nameKey)) {
            return (Branch) run.meanings.get(nameKey);   // written exactly as in the app
        }
        List<Branch> active = new ArrayList<>();
        for (Branch b : run.branches) {
            if (b.active) {
                active.add(b);
            }
        }
        NameMatcher.Result<Branch> found = NameMatcher.branch(text, yearCounts ? year : 0,
                active);
        if (found.candidates.isEmpty()) {
            // Perhaps one that is deactivated: saving decides what that means.
            NameMatcher.Result<Branch> any = NameMatcher.branch(text, yearCounts ? year : 0,
                    run.branches);
            found = any.match != null ? any : found;
        }
        if (found.match != null && (isWritten(text, found.match.code)
                || isWritten(text, found.match.name))) {
            run.meanings.put(nameKey, found.match);
            return found.match;
        }
        Branch branch = meaning(run, ImportReport.NameKind.BRANCH, key,
                text + (yearCounts ? ", Year " + year : ""), "", in, found.match,
                found.candidates, NameMatcher.nearestFirst(text, active,
                        b -> b.code + " " + b.name), b -> b.id, b -> b.code + ": " + b.name);
        String problem = found.candidates.size() > 1 ? "\"" + text + "\" could be "
                + list(found.candidates, b -> b.code) + CHOOSE
                : "There is no branch called \"" + text + "\""
                + (yearCounts ? " in Year " + year : "") + CHOOSE;
        run.names.get(nameKey).problem = problem;
        if (branch == null) {
            out.error(problem);
        }
        return branch;
    }

    private static boolean isWritten(String text, String name) {
        return ImportValues.key(text).equals(ImportValues.key(name));
    }

    /** "Men's Team, Men's Singles". */
    private static <T> String list(List<T> items, NameMatcher.Names<T> names) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < items.size() && i < 5; i++) {
            text.append(i == 0 ? "" : " or ").append(names.of(items.get(i)));
        }
        return text + (items.size() > 5 ? " or others" : "");
    }

    // ----- Helpers -----

    private static void problem(List<String> problems, Runnable check) {
        try {
            check.run();
        } catch (ValidationException e) {
            problems.add(e.getMessage());
        }
    }

    private static String butGot(String value) {
        return value.isEmpty() ? "; the cell is empty" : ", not \"" + value + "\"";
    }
}
