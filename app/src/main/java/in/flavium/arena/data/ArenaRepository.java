package in.flavium.arena.data;

import in.flavium.arena.imports.ImportOptions;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.model.AdminAudit;
import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;
import in.flavium.arena.model.DashboardStats;
import in.flavium.arena.model.EventEntry;
import in.flavium.arena.model.EventRound;
import in.flavium.arena.model.Match;
import in.flavium.arena.model.MedalRow;
import in.flavium.arena.model.MedalWin;
import in.flavium.arena.model.MatchEvent;
import in.flavium.arena.model.MatchPeriod;
import in.flavium.arena.model.Registration;
import in.flavium.arena.model.ScoreAudit;
import in.flavium.arena.model.Sport;
import in.flavium.arena.model.SportTemplate;
import in.flavium.arena.model.StandingRow;
import in.flavium.arena.model.User;

import java.util.List;

/**
 * Every data operation the screens need.
 *
 * The screens only know this interface, never SQLite. The local version is
 * SqliteArenaRepository; an online version can implement the same interface later.
 *
 * "actor" is the logged-in user (null for a guest). Every method that changes data
 * checks the actor's role and throws PermissionDeniedException when it is not allowed.
 * Wrong input throws ValidationException and a stale update throws ConflictException.
 */
public interface ArenaRepository {

    // ----- Users -----
    /** expectedRole is the role chosen on the login screen; it must match the stored role. */
    User login(String email, String password, String expectedRole);

    /**
     * Logs in and opens a session. An account has one live session at a time: if it
     * already has one, the login is refused with SessionActiveException unless
     * "takeOver" is true, in which case the other session is signed out first.
     * "device" is a name shown to the person who is refused, for example the phone model.
     */
    User login(String email, String password, String expectedRole, String device,
               boolean takeOver);

    /**
     * Opens a session for someone whose password the SERVER has just checked (online
     * sign-in). The local password is not consulted: a device that received its accounts
     * from the server has none. The account must exist here, be active and have the
     * expected role. Any earlier local session of the account is ended.
     */
    User loginVerified(String userId, String expectedRole, String device);

    /** The user of a saved session, or null when that session is no longer live. */
    User resumeSession(String sessionId);

    /** Why a session ended: TAKEN_OVER, EXPIRED, LOGGED_OUT..., or "" while it is live. */
    String getSessionEndReason(String sessionId);

    /** Ends the session of this user, so the account can log in again anywhere. */
    void logout(User actor);

    User getUser(String id);

    /** The logged-in organiser changes their own password; the current one must be given. */
    void changeOwnPassword(User actor, String currentPassword, String newPassword);

    boolean hasFaculty();

    /** Works only while there is no Faculty account, and only for the configured email. */
    User createFirstFaculty(String name, String email, String password, String authorisedEmail);

    List<User> getUsers(User actor);

    List<User> getAsooCores(User actor);

    /** branchId is required for a Branch Captain and ignored for every other role. */
    String createUser(User actor, String name, String email, String password, String role,
                      String branchId);

    void updateUser(User actor, String userId, String name, String email, String role,
                    String branchId);

    void resetPassword(User actor, String userId, String newPassword);

    void setUserActive(User actor, String userId, boolean active);

    /**
     * Faculty only: the sports a Coach looks after. The list replaces the earlier one.
     * A Coach manages categories, registrations, fixtures and results of these sports.
     */
    void setCoachSports(User actor, String userId, List<String> sportIds);

    void deleteUser(User actor, String userId);

    // ----- Branches, settings, administrative log -----
    List<Branch> getBranches();

    Branch getBranch(String id);

    /** Faculty only. Renaming a branch also renames its teams. */
    String saveBranch(User actor, Branch branch);

    void setBranchActive(User actor, String id, boolean active);

    /** A Faculty-controlled switch, see AppSettings. */
    boolean getFlag(String key);

    void setFlag(User actor, String key, boolean value);

    List<AdminAudit> getAdminAudit(User actor);

    // ----- Sports -----
    List<Sport> getSports();

    Sport getSport(String id);

    // ----- Sport catalogue -----
    List<SportTemplate> getTemplates();

    SportTemplate getTemplate(String key);

    /**
     * Adds a sport from the catalogue. For the "custom" template a name is required;
     * for every other template the name comes from the template.
     */
    String addSportFromTemplate(User actor, String templateKey, String name,
                                String description);

    String saveSport(User actor, Sport sport);

    void deleteSport(User actor, String id);

    // ----- Categories -----
    List<Category> getCategories(String sportId);

    Category getCategory(String id);

    String saveCategory(User actor, Category category);

    void deleteCategory(User actor, String id);

    // ----- Registrations -----
    List<Registration> getRegistrations(User actor, String categoryId);

    /** Registrations of one branch in every category, as far as the actor may see them. */
    List<Registration> getRegistrationsOfBranch(User actor, String branchId);

    Registration getRegistration(User actor, String id);

    /** The only change a captain may still make to an approved team. */
    void setRegistrationLogo(User actor, String id, String logoPath);

    String saveRegistration(User actor, Registration registration);

    void setRegistrationStatus(User actor, String id, String status);

    void deleteRegistration(User actor, String id);

    // ----- Fixtures and scores -----

    /** All matches of one category, or of every category when categoryId is null. */
    List<Match> getMatches(String categoryId);

    List<Match> getMatchesOfBranch(String branchId);

    Match getMatch(String id);

    String saveFixture(User actor, Match match);

    void deleteFixture(User actor, String id);

    void updateScore(User actor, String matchId, int expectedVersion,
                     Integer scoreA, Integer scoreB, String note, String status);

    /** The same, also saving the period in play and a penalty shoot-out score. */
    void updateScore(User actor, String matchId, int expectedVersion,
                     Integer scoreA, Integer scoreB, String note, String status,
                     int currentPeriod, Integer penA, Integer penB);

    /** Start, pause, resume, postpone or complete a match without changing its score. */
    void setMatchStatus(User actor, String matchId, int expectedVersion, String status);

    /**
     * Cricket and chess: the super over or tie-break that decides a level match which
     * needs a winner. Two nulls remove it.
     */
    void saveTieBreak(User actor, String matchId, int expectedVersion, Integer sideA,
                      Integer sideB);

    // ----- Sport-specific scoring -----

    /** The sets (or games, frames, pulls) or the innings of a match, in order. */
    List<MatchPeriod> getPeriods(String matchId);

    /** Sets engine: the new total of one set. The match is recalculated from all sets. */
    void saveSetScore(User actor, String matchId, int expectedVersion, int setNumber,
                      int scoreA, int scoreB, int tieBreakA, int tieBreakB);

    /** Lawn tennis: one point to side "A" or "B". */
    void scoreTennisPoint(User actor, String matchId, int expectedVersion, String side);

    /** Cricket: the totals of one innings. */
    void saveInnings(User actor, String matchId, int expectedVersion, int number, String side,
                     int runs, int wickets, int overs, int ballsInOver, int extras);

    List<MatchEvent> getEvents(String matchId);

    String addEvent(User actor, String matchId, int minute, String side, String type,
                    String player);

    void deleteEvent(User actor, String eventId);

    void finaliseMatch(User actor, String matchId, int expectedVersion);

    /** Makes a final result editable again. A reason is required and recorded. */
    void reopenMatch(User actor, String matchId, int expectedVersion, String reason);

    void correctFinalResult(User actor, String matchId, int expectedVersion,
                            Integer scoreA, Integer scoreB, String note, String reason);

    List<ScoreAudit> getScoreAudit(User actor, String matchId);

    // ----- Heats and finals: races, relays, swimming, discus, shot put -----

    List<EventRound> getRounds(String categoryId);

    EventRound getRound(String id);

    String saveRound(User actor, EventRound round);

    void deleteRound(User actor, String id);

    /** Entrants with their results, placed ones first. Public information. */
    List<EventEntry> getEntries(String roundId);

    /** lane is the lane of a race, or the throwing order (0 = next free) of a field event. */
    String addEntry(User actor, String roundId, String registrationId, int lane);

    void removeEntry(User actor, String entryId);

    void setRoundStatus(User actor, String roundId, int expectedVersion, String status);

    /** A race result: time in thousandths of a second (null to clear) and a status. */
    void saveTimedResult(User actor, String entryId, int expectedVersion, Integer timeMs,
                         String resultStatus);

    /** One throw: distance in centimetres, or a foul. */
    void saveAttempt(User actor, String entryId, int expectedVersion, int number,
                     Integer distanceCm, boolean foul);

    /** Disqualified, did not start, did not finish, or back to a normal result. */
    void setEntryStatus(User actor, String entryId, int expectedVersion, String resultStatus);

    void finaliseRound(User actor, String roundId, int expectedVersion);

    void reopenRound(User actor, String roundId, int expectedVersion, String reason);

    List<ScoreAudit> getRoundAudit(User actor, String roundId);

    /** Draws the final of a race from the official results of its heats. */
    String createFinalFromHeats(User actor, String categoryId);

    // ----- CSV import: Faculty and Core only -----

    /**
     * Checks a CSV file of registrations and reports on every row. When the options say
     * "save", the rows without a problem are also stored. Wrong rows and entries that
     * exist are skipped, and nothing that exists is changed.
     */
    ImportReport importRegistrations(User actor, String csv, ImportOptions options);

    /** The same for fixtures, which can only use approved registrations. */
    ImportReport importFixtures(User actor, String csv, ImportOptions options);

    // ----- Standings and statistics -----
    List<StandingRow> getStandings(String categoryId);

    /**
     * Medals decided so far, from official results only: in one category, or in the
     * whole festival when categoryId is null. Public information.
     */
    List<MedalWin> getMedals(String categoryId);

    /** Medals of every active branch, ordered by gold, then silver, then bronze. */
    List<MedalRow> getMedalTable();

    DashboardStats getStats(User actor);
}
