package in.flavium.arena.data;

import android.database.sqlite.SQLiteDatabase;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import in.flavium.arena.auth.AccessControl;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.imports.ImportTable;
import in.flavium.arena.imports.ImportValues;
import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;
import in.flavium.arena.model.Match;
import in.flavium.arena.model.Registration;
import in.flavium.arena.model.Sport;
import in.flavium.arena.model.SportTemplate;
import in.flavium.arena.model.User;

/**
 * Registrations and fixtures from a CSV file. SqliteArenaRepository hands these calls on.
 *
 * How the rules stay the same as for manual entry: every row is saved with the very
 * methods the forms use, saveRegistration and saveFixture, inside one transaction. A
 * preview takes that transaction back at the end, and so does an import in which any
 * row was refused. A file is therefore stored completely or not at all, and the rows
 * are checked against each other too (a category that becomes full half-way, for example).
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
        ImportReport report;
        List<Sport> sports;
        List<Branch> branches;
        /** What was registered or scheduled before this import, by category id. */
        final Map<String, List<Registration>> registrations = new HashMap<>();
        final Map<String, List<Match>> matches = new HashMap<>();
        /** The rows read so far: what they are about, and {row number, their details}. */
        final Map<String, String[]> seen = new HashMap<>();
    }

    private interface RowImport {
        void run(Run run, ImportTable.Row in, ImportReport.Row out);
    }

    ImportReport importRegistrations(User actor, String csv, boolean approve, boolean save) {
        return run(actor, ImportReport.Kind.REGISTRATIONS, csv,
                ImportTable.REGISTRATION_COLUMNS, save,
                approve ? "approved" : "pending",
                (run, in, out) -> registration(run, in, out, approve));
    }

    ImportReport importFixtures(User actor, String csv, boolean save) {
        return run(actor, ImportReport.Kind.FIXTURES, csv, ImportTable.FIXTURE_COLUMNS, save,
                "", this::fixture);
    }

    private ImportReport run(User actorArg, ImportReport.Kind kind, String csv,
                             String[] columns, boolean save, String status, RowImport each) {
        User actor = repo.trusted(actorArg);
        AccessControl.require(AccessControl.canImportCsv(actor), actor,
                "import a CSV file");
        ImportTable table = new ImportTable(csv, columns);

        Run run = new Run();
        run.actor = actorArg;
        run.report = new ImportReport(kind);
        ImportReport report = run.report;
        if (!table.ignoredColumns.isEmpty()) {
            report.notes.add("Columns that are not used: "
                    + android.text.TextUtils.join(", ", table.ignoredColumns) + ".");
        }

        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try {
            run.sports = repo.getSports();
            run.branches = repo.getBranches();
            for (ImportTable.Row in : table.rows) {
                ImportReport.Row out = new ImportReport.Row();
                out.number = in.number;
                out.title = "Row " + in.number;
                report.rows.add(out);
                if (in.hasExtraCells()) {
                    out.error("There are more values than columns. A value that contains a "
                            + "comma must be in quotes.");
                }
                each.run(run, in, out);
            }
            int added = report.count(ImportReport.State.NEW);
            if (save && !report.hasErrors()) {
                if (added > 0) {
                    int skipped = report.count(ImportReport.State.DUPLICATE);
                    DbHelper.writeAdminAudit(db, actor.id, actor.name, "CSV_IMPORT",
                            report.amount(added) + " imported"
                                    + (status.isEmpty() ? "" : " as " + status)
                                    + (skipped == 0 ? "" : ", " + skipped
                                    + (skipped == 1 ? " duplicate" : " duplicates")
                                    + " skipped"));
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

    private void registration(Run run, ImportTable.Row in, ImportReport.Row out,
                              boolean approve) {
        Category category = category(run, in, out);
        Branch branch = branch(run, in.get(ImportTable.BRANCH_CODE), ImportTable.BRANCH_CODE,
                out);
        int year = year(branch, in.get(ImportTable.YEAR), out);

        Registration r = new Registration();
        r.year = year;
        r.teamLabel = in.get(ImportTable.TEAM_LABEL);
        r.name = in.get(ImportTable.NAME);
        r.contactName = in.get(ImportTable.CONTACT);
        r.contactPhone = in.get(ImportTable.PHONE);
        r.members = in.get(ImportTable.MEMBERS).replace(';', '\n');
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
        problem(problems, () -> RegistrationStore.checkDeadline(category));

        if (branch != null && year != 0 && !name.isEmpty()) {
            r.branchId = branch.id;
            if (isDuplicateRegistration(run, in, out, category, r)) {
                return;
            }
        }
        for (String problem : problems) {
            out.error(problem);
        }
        if (out.state == ImportReport.State.ERROR) {
            return;
        }

        try {
            String id = repo.saveRegistration(run.actor, r);
            if (approve) {
                repo.setRegistrationStatus(run.actor, id, Registration.STATUS_APPROVED);
            }
        } catch (ValidationException e) {
            out.error(e.getMessage());
            return;
        }
        if (team && !r.name.isEmpty()
                && !ImportValues.key(r.name).equals(ImportValues.key(name))) {
            out.messages.add("Teams are named after their branch and year, so \"" + r.name
                    + "\" is not used.");
        } else if (!team && !(r.members.trim().isEmpty() && r.teamLabel.isEmpty())) {
            out.messages.add("Members and Team label are not used in an individual category.");
        }
    }

    /**
     * The academic year of a row. A branch such as "Computer Science 2nd Year" already
     * says it, so the cell may be empty; when it is filled in, it has to agree.
     */
    private static int year(Branch branch, String cell, ImportReport.Row out) {
        int year = ImportValues.year(cell);
        int branchYear = branch == null ? 0 : branch.yearInName();
        if (cell.isEmpty() && (branchYear != 0 || branch == null)) {
            return branchYear;   // without a branch, the missing branch is the error
        }
        if (year == 0) {
            out.error("Academic year must be 1, 2, 3 or 4" + butGot(cell) + ".");
        } else if (branchYear != 0 && year != branchYear) {
            out.error("Academic year is " + year + ", but the branch " + branch.code + " is "
                    + branch.name + ". Correct one of them, or leave Academic year empty.");
        }
        return year;
    }

    /**
     * The same team is the same branch, year and label in a category; the same
     * participant is the same name, branch and year. An entry that is already there is
     * left exactly as it is.
     */
    private boolean isDuplicateRegistration(Run run, ImportTable.Row in, ImportReport.Row out,
                                            Category category, Registration r) {
        String identity = identity(category, r);
        String details = details(r);

        if (!run.registrations.containsKey(category.id)) {
            run.registrations.put(category.id, repo.getRegistrations(run.actor, category.id));
        }
        // An earlier row of the file is looked at first: two different entries for one
        // team are a mistake in the file, even when the team is already registered.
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
        if (earlier == null) {
            run.seen.put(identity, new String[]{String.valueOf(in.number), details});
        }
        for (Registration stored : run.registrations.get(category.id)) {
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
                + ImportValues.key(category.isTeam() ? r.teamLabel : r.name);
    }

    private static String details(Registration r) {
        StringBuilder members = new StringBuilder();
        for (String member : r.members.split("[\\n,]")) {
            if (!member.trim().isEmpty()) {
                members.append(ImportValues.key(member)).append(";");
            }
        }
        return ImportValues.key(r.contactName) + "|" + ImportValues.key(r.contactPhone) + "|"
                + members;
    }

    // =====================================================================
    // One fixture
    // =====================================================================

    private void fixture(Run run, ImportTable.Row in, ImportReport.Row out) {
        Category category = category(run, in, out);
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
        match.time = ImportValues.time(in.get(ImportTable.TIME));
        if (match.round.isEmpty()) {
            out.error("Round or stage is required.");
        }
        if (match.date == null) {
            out.error("Date must look like 2027-01-31 or 31-01-2027 (day before month), "
                    + "or TBD"
                    + butGot(in.get(ImportTable.DATE)) + ".");
        }
        if (match.time == null) {
            out.error("Time must look like 16:30" + butGot(in.get(ImportTable.TIME)) + ".");
        }
        String email = in.get(ImportTable.ASOO_EMAIL);
        if (!email.isEmpty()) {
            for (User asoo : repo.getAsooCores(run.actor)) {
                if (email.equalsIgnoreCase(asoo.email)) {
                    match.assignedTo = asoo.id;
                }
            }
            if (match.assignedTo == null) {
                out.error("There is no active Asoo Core with the email " + email + ".");
            }
        }

        Registration a = side(run, category, in.get(ImportTable.BRANCH_A),
                in.get(ImportTable.LABEL_A), "A", out);
        Registration b = side(run, category, in.get(ImportTable.BRANCH_B),
                in.get(ImportTable.LABEL_B), "B", out);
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
        if (out.state == ImportReport.State.ERROR || isDuplicateFixture(run, in, out, match)) {
            return;
        }
        try {
            repo.saveFixture(run.actor, match);
        } catch (ValidationException e) {
            out.error(e.getMessage());
        }
    }

    /**
     * The same fixture is the same two sides in the same round of a category, whichever
     * is named first. The date is left out on purpose: a match that was moved to another
     * day after the first import must not be added again by a second one.
     */
    private boolean isDuplicateFixture(Run run, ImportTable.Row in, ImportReport.Row out,
                                       Match match) {
        String identity = identity(match);
        String details = match.date + "|" + match.time + "|" + ImportValues.key(match.venue)
                + "|" + match.assignedTo;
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
        run.seen.put(identity, new String[]{String.valueOf(in.number), details});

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

    private static String identity(Match m) {
        boolean inOrder = m.teamAId.compareTo(m.teamBId) < 0;
        return m.categoryId + "|" + ImportValues.key(m.round) + "|"
                + (inOrder ? m.teamAId : m.teamBId) + "|" + (inOrder ? m.teamBId : m.teamAId);
    }

    /**
     * Finds the approved registration that a branch code and a label stand for. The file
     * has no column for the year, so when a branch has several teams in the category the
     * label names the year as well: "Year 3" or "Year 3 Team B". In an individual
     * category the label is the participant's name.
     */
    private Registration side(Run run, Category category, String code, String label,
                              String letter, ImportReport.Row out) {
        Branch branch = branch(run, code, "Branch " + letter + " code", out);
        if (category == null || branch == null) {
            return null;
        }
        String column = "Team label " + letter;
        if (!category.isTeam() && label.isEmpty()) {
            out.error("Write the participant's name in " + column + ".");
            return null;
        }
        if (!run.registrations.containsKey(category.id)) {
            run.registrations.put(category.id, repo.getRegistrations(run.actor, category.id));
        }
        List<Registration> found = new ArrayList<>();
        List<Registration> ofBranch = new ArrayList<>();
        for (Registration r : run.registrations.get(category.id)) {
            if (branch.id.equals(r.branchId)) {
                ofBranch.add(r);
                if (ImportValues.key(category.isTeam() ? r.teamLabel : r.name)
                        .equals(ImportValues.key(label))) {
                    found.add(r);
                }
            }
        }
        String[] yearAndLabel = ImportValues.yearAndLabel(label);
        if (found.isEmpty() && category.isTeam() && yearAndLabel != null) {
            for (Registration r : ofBranch) {
                if (r.year == Integer.parseInt(yearAndLabel[0])
                        && ImportValues.key(r.teamLabel).equals(yearAndLabel[1])) {
                    found.add(r);
                }
            }
        }
        List<Registration> approved = new ArrayList<>();
        for (Registration r : found) {
            if (r.isApproved()) {
                approved.add(r);
            }
        }
        if (approved.size() == 1) {
            return approved.get(0);
        }
        String who = branch.code + (label.isEmpty() ? "" : " \"" + label + "\"");
        if (approved.size() > 1) {
            out.error("Side " + letter + ": " + who + " could be " + names(approved)
                    + ". Write the year in " + column + ", for example \"Year "
                    + approved.get(0).year + (label.isEmpty() ? "" : " " + label) + "\".");
        } else if (!found.isEmpty()) {
            out.error("Side " + letter + ": " + found.get(0).name + " is not approved yet.");
        } else {
            out.error("Side " + letter + ": " + who + " is not registered in this category."
                    + (ofBranch.isEmpty() ? "" : " This branch has " + names(ofBranch) + "."));
        }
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

    private Category category(Run run, ImportTable.Row in, ImportReport.Row out) {
        String sportName = in.get(ImportTable.SPORT);
        String categoryName = in.get(ImportTable.CATEGORY);
        out.detail = sportName + (categoryName.isEmpty() ? "" : ", " + categoryName);
        if (categoryName.isEmpty()) {
            out.error("Category is required.");
        }
        if (sportName.isEmpty()) {
            out.error("Sport is required.");
            return null;
        }
        Sport sport = null;
        for (Sport s : run.sports) {
            if (ImportValues.key(s.name).equals(ImportValues.key(sportName))) {
                sport = s;
            }
        }
        if (sport == null) {
            out.error("There is no sport called \"" + sportName + "\". Check the spelling, or "
                    + "add the sport in the app first.");
            return null;
        }
        if (categoryName.isEmpty()) {
            return null;
        }
        for (Category c : repo.getCategories(sport.id)) {
            if (ImportValues.key(c.name).equals(ImportValues.key(categoryName))) {
                return c;
            }
        }
        out.error(sport.name + " has no category called \"" + categoryName + "\". Check the "
                + "spelling, or add the category in the app first.");
        return null;
    }

    /** The branch with this code. Codes may repeat, so an unclear one is an error. */
    private static Branch branch(Run run, String code, String column, ImportReport.Row out) {
        if (code.isEmpty()) {
            out.error(column + " is required.");
            return null;
        }
        List<Branch> active = new ArrayList<>();
        List<Branch> all = new ArrayList<>();
        for (Branch b : run.branches) {
            if (ImportValues.key(b.code).equals(ImportValues.key(code))) {
                all.add(b);
                if (b.active) {
                    active.add(b);
                }
            }
        }
        if (active.size() == 1) {
            return active.get(0);
        }
        if (all.size() == 1) {
            return all.get(0);   // deactivated: saving decides what that means
        }
        out.error(all.isEmpty() ? "There is no branch with the code \"" + code + "\"."
                : "More than one branch has the code \"" + code + "\". Give them different "
                + "codes in the app first.");
        return null;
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
