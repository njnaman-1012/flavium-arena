package in.flavium.arena;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.content.Context;
import android.database.DatabaseUtils;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import in.flavium.arena.data.ArenaRepository;
import in.flavium.arena.data.DbHelper;
import in.flavium.arena.data.DevData;
import in.flavium.arena.data.PermissionDeniedException;
import in.flavium.arena.data.SqliteArenaRepository;
import in.flavium.arena.export.ExportService;
import in.flavium.arena.imports.CsvReader;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.imports.ImportReport.State;
import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;
import in.flavium.arena.model.Match;
import in.flavium.arena.model.Registration;
import in.flavium.arena.model.Role;
import in.flavium.arena.model.RuleSet;
import in.flavium.arena.model.Sport;
import in.flavium.arena.model.SportTemplate;
import in.flavium.arena.model.User;
import in.flavium.arena.sync.SyncEngine;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.Arrays;

/**
 * Registrations and fixtures from a CSV file: what is accepted, what is refused with
 * which row number, that nothing is half-saved, and that a second import adds nothing.
 * Uses temporary in-memory databases with the development festival.
 */
@RunWith(AndroidJUnit4.class)
public class ImportInstrumentedTest {

    private static final String REG = "Sport,Category,Branch code,Academic year,Team label,"
            + "Team or participant,Captain or contact,Contact phone,Members (separated by ;)\n";
    private static final String FIX = "Sport,Category,Round,Date,Time,Venue,Branch A code,"
            + "Team label A,Branch B code,Team label B,Asoo Core email (optional)\n";
    private static final String SEVEN = "P1; P2;P3 ; P4;P5;P6;P7";

    private Context context;
    private DbHelper helper;
    private ArenaRepository repo;
    private User faculty, core;
    private Category sevens, singles;

    @Before
    public void setUp() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        helper = new DbHelper(context, null, true);
        repo = new SqliteArenaRepository(helper);
        String password = DevData.newPassword();
        faculty = repo.createFirstFaculty("Test Faculty", "faculty@flavium.test", password,
                "faculty@flavium.test");
        core = repo.login(DevData.CORE_EMAIL, DevData.CORE_PASSWORD, Role.CORE);
        sevens = find("Football", "Men's 7-a-side");
        singles = find("Badminton", "Women's Singles");
    }

    @After
    public void tearDown() {
        helper.close();
    }

    private Category find(String sportName, String name) {
        for (Sport s : repo.getSports()) {
            for (Category c : repo.getCategories(s.id)) {
                if (s.name.equals(sportName) && c.name.equals(name)) {
                    return c;
                }
            }
        }
        throw new IllegalStateException(sportName + ", " + name);
    }

    private long count(String table) {
        return DatabaseUtils.queryNumEntries(helper.getReadableDatabase(), table);
    }

    private Registration registration(Category c, String name) {
        for (Registration r : repo.getRegistrations(core, c.id)) {
            if (r.name.equals(name)) {
                return r;
            }
        }
        throw new IllegalStateException("Not registered: " + name);
    }

    private static ImportReport.Row row(ImportReport report, int number) {
        for (ImportReport.Row r : report.rows) {
            if (r.number == number) {
                return r;
            }
        }
        throw new IllegalStateException("No row " + number);
    }

    private static void error(ImportReport report, int number, String... parts) {
        ImportReport.Row r = row(report, number);
        assertEquals("Row " + number + " " + r.messages, State.ERROR, r.state);
        for (String part : parts) {
            assertTrue("Row " + number + " should mention \"" + part + "\": " + r.messages,
                    r.messages.toString().contains(part));
        }
    }

    // ----- Registrations -----

    @Test
    public void aPreviewSavesNothingAndTheImportSavesEverything() {
        String csv = "\uFEFF" + REG
                + "football,men\u2019s 7-a-side,me,2nd year,,,\"Singh, Kabir\",9000000101,"
                + SEVEN + "\r\n\r\n"
                + "Badminton,Women's Singles,IT,3,,Riya Shah,Riya Shah,9000000102,\r\n";
        long registrations = count("registrations");
        long log = count("admin_audit");
        ImportReport preview = repo.importRegistrations(core, csv, true, false);
        assertFalse(preview.saved);
        assertEquals(2, preview.count(State.NEW));
        assertEquals("Mechanical Engineering — Year 2", row(preview, 2).title);
        assertEquals(registrations, count("registrations"));
        assertEquals(log, count("admin_audit"));

        ImportReport done = repo.importRegistrations(core, csv, false, true);
        assertTrue(done.saved);
        assertEquals(registrations + 2, count("registrations"));
        Registration team = registration(sevens, "Mechanical Engineering — Year 2");
        assertEquals(Registration.STATUS_PENDING, team.status);
        assertEquals("Singh, Kabir", team.contactName);
        assertEquals("P1\nP2\nP3\nP4\nP5\nP6\nP7", team.members);
        assertEquals(3, registration(singles, "Riya Shah").year);
        // One line in the administrative log says who imported what.
        assertEquals("CSV_IMPORT", repo.getAdminAudit(faculty).get(0).action);
        assertEquals("Test Core", repo.getAdminAudit(faculty).get(0).actorName);
        assertEquals("2 registrations imported as pending",
                repo.getAdminAudit(faculty).get(0).detail);
    }

    @Test
    public void approveAllStoresApprovedRegistrationsThatFixturesCanUse() {
        repo.importRegistrations(faculty, REG
                + "Football,Men's 7-a-side,ME,2,,,A,1," + SEVEN + "\n"
                + "Football,Men's 7-a-side,CE,2,,,B,2," + SEVEN + "\n", true, true);
        assertTrue(registration(sevens, "Mechanical Engineering — Year 2").isApproved());
        ImportReport fixtures = repo.importFixtures(faculty, FIX
                + "Football,Men's 7-a-side,Friendly,01-02-2027,4:30 PM,Main Ground,"
                + "ME,Year 2,CE,Year 2,ASOO@flavium.test\n", true);
        assertTrue(fixtures.rows.get(0).messages.toString(), fixtures.saved);
        for (Match m : repo.getMatches(sevens.id)) {
            if (m.round.equals("Friendly")) {
                assertEquals("2027-02-01", m.date);
                assertEquals("16:30", m.time);
                assertEquals("Test Asoo Core", m.assignedName);
                assertEquals(Match.STATUS_UPCOMING, m.status);
                assertEquals(faculty.id, m.updatedBy);
                return;
            }
        }
        fail("The fixture is missing");
    }

    @Test
    public void everyProblemIsReportedWithItsRowAndNothingIsSaved() {
        String csv = REG
                + "Football,Men's 7-a-side,ME,2,,,A,1," + SEVEN + "\n"               // fine
                + "Fotball,Sevens,ME,2,,,A,1," + SEVEN + "\n"
                + "Football,Nines,XX,7,,,A,1," + SEVEN + "\n"
                + "Football,Men's 7-a-side,,2,,,A,9.87654E+09,P1;P1\n"
                + "Badminton,Women's Singles,IT,3,,,Contact,1,\n"
                + "Football,Men's 7-a-side,EXTC,2,,,A,1,P1;P2\n"
                + "Football,Men's 7-a-side,EXTC,1,,,A,1," + SEVEN + ",oops\n";
        long before = count("registrations");
        long sports = count("sports");
        ImportReport report = repo.importRegistrations(core, csv, true, true);
        assertFalse(report.saved);
        assertEquals(before, count("registrations"));
        assertEquals(sports, count("sports"));
        assertEquals(State.NEW, row(report, 2).state);
        error(report, 3, "no sport called \"Fotball\"");
        error(report, 4, "no category called \"Nines\"", "no branch with the code \"XX\"",
                "Academic year");
        error(report, 5, "Branch code is required", "shortened the contact phone",
                "listed more than once");
        error(report, 6, "Participant name is required");
        error(report, 7, "You listed 2");
        error(report, 8, "more values than columns");
    }

    @Test
    public void theSameFileTwiceAddsNothingAndRepeatedRowsAreReported() {
        String csv = REG
                + "Football,Men's 7-a-side,ME,2,,,A,1," + SEVEN + "\n"
                + "FOOTBALL,Men's 7-a-side,me,Year 2,,,a,1," + SEVEN + "\n"
                + "Football,Men's 7-a-side,CE,3,,,Someone else,1," + SEVEN + "\n";
        ImportReport first = repo.importRegistrations(core, csv, false, true);
        assertTrue(first.saved);
        assertEquals(1, first.count(State.NEW));
        assertEquals("[Same as row 2.]", row(first, 3).messages.toString());
        // The team that was there already keeps its own details.
        assertTrue(row(first, 4).messages.get(0).startsWith("Already registered (approved)"));
        assertTrue(row(first, 4).messages.get(0).contains("not applied"));
        assertEquals("Arjun Mehta",
                registration(sevens, "Computer Engineering — Year 3").contactName);

        long after = count("registrations");
        long log = count("admin_audit");
        ImportReport second = repo.importRegistrations(core, csv, true, true);
        assertEquals(0, second.count(State.NEW));
        assertEquals(3, second.count(State.DUPLICATE));
        assertEquals(after, count("registrations"));
        assertEquals("An import that adds nothing is not logged", log, count("admin_audit"));
        // A skipped entry is left alone: it does not become approved either.
        assertEquals(Registration.STATUS_PENDING,
                registration(sevens, "Mechanical Engineering — Year 2").status);

        // Two different entries for one team are a mistake, not a duplicate.
        error(repo.importRegistrations(core, REG
                + "Football,Men's 7-a-side,EXTC,2,,,A,1," + SEVEN + "\n"
                + "Football,Men's 7-a-side,EXTC,2,,,B,2," + SEVEN + "\n", false, true),
                3, "Row 2 is the same team");
    }

    @Test
    public void theLimitsOfACategoryCountTheRowsOfTheFileToo() {
        Category cup = category("volleyball", "Small Cup", RuleSet.MAX_ENTRIES, "2");
        StringBuilder members = new StringBuilder();
        for (int i = 1; i <= cup.minSize; i++) {
            members.append("V").append(i).append(";");
        }
        String csv = REG + "Volleyball,Small Cup,CE,1,,,A,1," + members + "\n"
                + "Volleyball,Small Cup,CE,1,Team B,,A,1," + members + "\n"
                + "Volleyball,Small Cup,IT,1,,,A,1," + members + "\n"
                + "Volleyball,Small Cup,ME,1,,,A,1," + members + "\n";
        ImportReport report = repo.importRegistrations(core, csv, false, true);
        assertFalse(report.saved);
        error(report, 3, "one team per branch");
        error(report, 5, "full");
        assertEquals(0, repo.getRegistrations(core, cup.id).size());

        cup.deadline = "2020-01-01";
        repo.saveCategory(core, cup);
        error(repo.importRegistrations(core, csv, false, false), 2, "deadline");
    }

    @Test
    public void onlyFacultyAndCoreMayImport() {
        User captain = repo.login(DevData.CAPTAIN_EMAIL, DevData.CAPTAIN_PASSWORD, Role.CAPTAIN);
        User asoo = repo.login(DevData.ASOO_EMAIL, DevData.ASOO_PASSWORD, Role.ASOO_CORE);
        String password = DevData.newPassword();
        String coachId = repo.createUser(faculty, "Coach", "coach@flavium.test", password,
                Role.COACH, null);
        repo.setCoachSports(faculty, coachId, Arrays.asList(sevens.sportId));
        User coach = repo.login("coach@flavium.test", password, Role.COACH);
        String csv = REG + "Football,Men's 7-a-side,CE,2,,,A,1," + SEVEN + "\n";
        for (User who : new User[]{captain, asoo, coach, null}) {
            try {
                repo.importRegistrations(who, csv, true, true);
                fail("Import allowed for " + (who == null ? "the public" : who.role));
            } catch (PermissionDeniedException expected) {
                // correct
            }
            try {
                repo.importFixtures(who, FIX + "Football\n", false);
                fail("Preview allowed for " + (who == null ? "the public" : who.role));
            } catch (PermissionDeniedException expected) {
                // correct
            }
        }
    }

    /** A branch that stands for one class, as "Computer Science 2nd Year" does. */
    private Branch classBranch() {
        Branch branch = new Branch();
        branch.name = "Computer Science 2nd Year";
        branch.code = "CS 2ND";
        branch.id = repo.saveBranch(faculty, branch);
        return branch;
    }

    @Test
    public void theYearComesFromABranchThatNamesIt() {
        classBranch();
        String start = "Football,Men's 7-a-side,CS 2ND,";
        ImportReport wrong = repo.importRegistrations(core, REG
                + start + "3,,,A,1," + SEVEN + "\n"
                + "Football,Men's 7-a-side,ME,,,,A,1," + SEVEN + "\n", true, true);
        assertFalse(wrong.saved);
        error(wrong, 2, "Academic year is 3", "CS 2ND is Computer Science 2nd Year");
        error(wrong, 3, "Academic year must be 1, 2, 3 or 4; the cell is empty");

        ImportReport done = repo.importRegistrations(core, REG
                + start + ",,,A,1," + SEVEN + "\n"
                + "Badminton,Women's Singles,CS 2ND,2nd year,,Riya Shah,Riya,1,\n", true, true);
        assertTrue(done.rows.get(0).messages.toString(), done.saved);
        assertEquals("Computer Science 2nd Year", done.rows.get(0).title);
        assertEquals(2, registration(sevens, "Computer Science 2nd Year").year);
        assertEquals("Computer Science 2nd Year",
                registration(singles, "Riya Shah").branchLine());
        // With or without the year it is the same team. The column may be missing too.
        ImportReport again = repo.importRegistrations(core, REG
                + start + "2,,,A,1," + SEVEN + "\n", true, true);
        assertEquals(1, again.count(State.DUPLICATE));
        ImportReport noColumn = repo.importRegistrations(core, REG.replace("Academic year,", "")
                + start + ",,A,1," + SEVEN + "\n", true, true);
        assertEquals(noColumn.rows.get(0).messages.toString(), 1,
                noColumn.count(State.DUPLICATE));

        ImportReport fixture = repo.importFixtures(core, FIX
                + "Football,Men's 7-a-side,Round 9,2027-02-01,,,CS 2ND,,IT,,\n", true);
        assertTrue(fixture.rows.get(0).messages.toString(), fixture.saved);
        assertTrue(fixture.rows.get(0).title.startsWith("Computer Science 2nd Year vs "));
    }

    @Test
    public void theFormFollowsTheSameYearRuleAndReportsDoNotRepeatTheYear() {
        Branch branch = classBranch();
        Registration r = new Registration();
        r.categoryId = sevens.id;
        r.branchId = branch.id;
        r.teamLabel = "";
        r.contactName = "A";
        r.contactPhone = "";
        r.members = SEVEN.replace(';', '\n');
        r.year = 3;
        try {
            repo.saveRegistration(core, r);
            fail("A year that contradicts the branch was accepted");
        } catch (in.flavium.arena.data.ValidationException expected) {
            assertTrue(expected.getMessage().contains("is Year 2"));
        }
        r.year = 0;
        r.id = repo.saveRegistration(core, r);
        assertEquals(2, registration(sevens, "Computer Science 2nd Year").year);

        ExportService exports = new ExportService(repo, core);
        String own = exports.branchRegistrations(branch.id).text();
        assertTrue(own.contains("Computer Science 2nd Year"));
        assertFalse(own, own.contains("Year 2") || own.contains("Academic year"));
        // Together with branches that need it, the column stays.
        assertTrue(exports.allRegistrations().text().contains("Academic year"));
        assertFalse(exports.branchMedals(branch.id).text().contains(",Year,"));

        // A name stored by an older version is still the same team.
        helper.getWritableDatabase().execSQL("UPDATE registrations SET name = "
                + "'Computer Science 2nd Year \u2014 Year 2' WHERE id = ?", new Object[]{r.id});
        r.id = null;
        try {
            repo.saveRegistration(core, r);
            fail("The same team was registered twice");
        } catch (in.flavium.arena.data.ValidationException expected) {
            assertTrue(expected.getMessage().contains("already has a team"));
        }
    }

    // ----- Fixtures -----

    @Test
    public void fixturesUseApprovedSidesOnlyAndSayWhatIsWrong() {
        long before = count("matches");
        ImportReport report = repo.importFixtures(core, FIX
                + "Football,Men's 7-a-side,Round 9,2027-02-01,16:00,Ground,CE,,IT,,\n"      // fine
                + "Football,Men's 7-a-side,Round 9,2027-02-01,16:00,Ground,CE,,CIVIL,,\n"
                + "Football,Men's 7-a-side,,31-02-2027,late,Ground,CE,Team Z,XX,,no@x.in\n"
                + "Football,Men's 7-a-side,Round 9,2027-02-01,,,ME,,ME,,\n"
                + "Badminton,Women's Singles,Final,2027-02-01,,,CE,Ananya Rao,IT,,\n", true);
        assertFalse(report.saved);
        assertEquals(before, count("matches"));
        assertEquals(State.NEW, row(report, 2).state);
        error(report, 3, "Civil Engineering — Year 2 is not approved yet");
        error(report, 4, "Round", "Date", "Time", "CE \"Team Z\" is not registered",
                "no branch with the code \"XX\"", "no active Asoo Core");
        error(report, 5, "cannot play against itself");
        error(report, 6, "participant's name in Team label B");
    }

    @Test
    public void aFixtureCanWaitForItsDate() {
        String row = "Football,Men's 7-a-side,Round 9,%s,,,CE,,IT,,\n";
        ImportReport report = repo.importFixtures(core, FIX + String.format(row, "TBD"), true);
        assertTrue(report.rows.get(0).messages.toString(), report.saved);
        assertTrue(report.rows.get(0).detail, report.rows.get(0).detail.endsWith("\nTBD"));
        java.util.List<Match> all = repo.getMatches(sevens.id);
        Match match = all.get(all.size() - 1);
        assertEquals("Undated fixtures come last", "Round 9", match.round);
        assertEquals("TBD", match.when());
        assertEquals(1, repo.importFixtures(core, FIX + String.format(row, ""), true)
                .count(State.DUPLICATE));

        // The date is chosen later in the form. An empty one is still a mistake there.
        match.date = "";
        try {
            repo.saveFixture(core, match);
            fail("A fixture was saved without a date or TBD");
        } catch (in.flavium.arena.data.ValidationException expected) {
            assertTrue(expected.getMessage().contains("TBD"));
        }
        match.date = "2027-02-05";
        match.time = "16:30";
        repo.saveFixture(core, match);
        assertEquals("2027-02-05 16:30", repo.getMatch(match.id).when());
    }

    @Test
    public void aBranchWithTeamsOfTwoYearsNeedsTheYearInTheLabel() {
        repo.importRegistrations(core, REG
                + "Football,Men's 7-a-side,CE,1,,,A,1," + SEVEN + "\n", true, true);
        String start = "Football,Men's 7-a-side,Round 9,2027-02-01,16:00,Ground,CE,";
        error(repo.importFixtures(core, FIX + start + ",IT,,\n", false), 2,
                "could be", "Year 1", "Year 3");
        ImportReport clear = repo.importFixtures(core, FIX + start + "Year 1,IT,,\n", true);
        assertTrue(clear.saved);
        assertEquals("Computer Engineering — Year 1 vs Information Technology — Year 3",
                clear.rows.get(0).title);
    }

    @Test
    public void theSameFixturesTwiceAddNothingEvenAfterAMatchWasMoved() {
        String csv = FIX
                + "Football,Men's 7-a-side,Round 9,2027-02-01,16:00,Ground,CE,,IT,,\n"
                + "Badminton,Women's Singles,Final,2027-02-02,,,CE,Ananya Rao,ME,sara khan,\n";
        assertEquals(2, repo.importFixtures(core, csv, true).count(State.NEW));
        long after = count("matches");
        for (Match m : repo.getMatches(sevens.id)) {
            if (m.round.equals("Round 9")) {
                m.date = "2027-02-05";
                repo.saveFixture(core, m);
            }
        }
        ImportReport again = repo.importFixtures(core, csv, true);
        assertEquals(2, again.count(State.DUPLICATE));
        assertTrue(row(again, 2).messages.get(0).contains("2027-02-05"));
        assertEquals(after, count("matches"));

        // The same two sides the other way round are the same fixture; a second meeting
        // in one round needs a name of its own.
        ImportReport twice = repo.importFixtures(core, FIX
                + "Football,Men's 7-a-side,Round 8,2027-02-01,16:00,Ground,CE,,IT,,\n"
                + "Football,Men's 7-a-side,Round 8,2027-02-01,16:00,Ground,IT,,CE,,\n"
                + "Football,Men's 7-a-side,Round 8,2027-02-09,16:00,Ground,IT,,CE,,\n", false);
        assertEquals(State.DUPLICATE, row(twice, 3).state);
        error(twice, 4, "leg 2");
    }

    @Test
    public void racesTakeRegistrationsButNoFixtures() {
        SportTemplate athletics = repo.getTemplate("athletics");
        String sportId = repo.addSportFromTemplate(core, "athletics", null, null);
        SportTemplate.Preset preset = athletics.presets.get(0);
        Category race = new Category();
        race.sportId = sportId;
        race.name = preset.name;
        race.deadline = "";
        race.rules = athletics.valuesFor(preset).toText();
        race = repo.getCategory(repo.saveCategory(core, race));
        assertFalse("The first race is for individuals", race.isTeam());
        String event = athletics.name + "," + race.name;
        assertTrue(repo.importRegistrations(core, REG
                + event + ",CE,1,,Runner One,R,1,\n"
                + event + ",IT,1,,Runner Two,R,2,\n", true, true).saved);
        error(repo.importFixtures(core, FIX + event
                + ",Final,2027-02-01,,,CE,Runner One,IT,Runner Two,\n", true), 2,
                "heats and finals");
    }

    // ----- Template and synchronisation -----

    @Test
    public void theTemplatesHaveExactlyTheHeadingsTheImportExpects() {
        ExportService exports = new ExportService(repo, core);
        assertEquals("Registrations_Template.xlsx", exports.registrationTemplate().fileName);
        assertEquals(CsvReader.parse(REG.replace("Academic year", "Academic year (optional)")),
                CsvReader.parse(CsvReader.decode(exports.registrationTemplate().content)));
        assertEquals(CsvReader.parse(FIX),
                CsvReader.parse(CsvReader.decode(exports.fixtureTemplate().content)));
    }

    @Test
    public void anExcelWorkbookIsImportedLikeACsvFile() {
        byte[] workbook = in.flavium.arena.export.ExcelWriter.write("Teams", CsvReader.parse(REG
                + "Football,Men's 7-a-side,ME,2,,,A & B,9816008923," + SEVEN + "\n"));
        ImportReport report = repo.importRegistrations(core, CsvReader.decode(workbook), true,
                true);
        assertTrue(report.rows.get(0).messages.toString(), report.saved);
        Registration team = registration(sevens, "Mechanical Engineering \u2014 Year 2");
        assertEquals("A & B", team.contactName);
        assertEquals("9816008923", team.contactPhone);
    }

    @Test
    public void importedRowsReachAnotherDeviceAndAPreviewSendsNothing() {
        FakeRemote server = new FakeRemote();
        SyncEngine here = new SyncEngine(helper, server);
        here.uploadAsFestival();
        String csv = REG + "Football,Men's 7-a-side,ME,2,,,A,1," + SEVEN + "\n";
        repo.importRegistrations(core, csv, true, false);
        assertEquals("A preview leaves nothing to send", 0, here.pendingCount());
        repo.importRegistrations(core, csv, true, true);
        assertEquals("The registration and the log line", 2, here.pendingCount());
        here.pushPending();

        DbHelper otherHelper = new DbHelper(context, null, false);
        try {
            new SyncEngine(otherHelper, server).joinFestival();
            assertEquals(1, DatabaseUtils.queryNumEntries(otherHelper.getReadableDatabase(),
                    "registrations", "name = 'Mechanical Engineering — Year 2' "
                            + "AND status = 'APPROVED' AND contact_phone = '1'"));
        } finally {
            otherHelper.close();
        }
    }

    private Category category(String templateKey, String name, String... changes) {
        SportTemplate template = repo.getTemplate(templateKey);
        String sportId = repo.addSportFromTemplate(core, templateKey, null, null);
        RuleSet rules = template.defaults();
        for (int i = 0; i < changes.length; i += 2) {
            rules.put(changes[i], changes[i + 1]);
        }
        Category c = new Category();
        c.sportId = sportId;
        c.name = name;
        c.deadline = "";
        c.rules = rules.toText();
        return repo.getCategory(repo.saveCategory(core, c));
    }
}
