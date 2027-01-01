package in.flavium.arena.imports;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import in.flavium.arena.data.ValidationException;

/**
 * A CSV file whose headings have been recognised: each row can be asked for its value in
 * a named column. The columns may be in any order, may have other common names ("Mobile
 * no." for the contact phone), and further columns are left alone. Lines above the
 * headings, such as a title, are skipped. Pure Java, covered by unit tests.
 */
public final class ImportTable {

    public static final String SPORT = "Sport";
    public static final String CATEGORY = "Category";

    // Registrations
    public static final String BRANCH_CODE = "Branch code";
    public static final String YEAR = "Academic year (optional)";
    public static final String TEAM_LABEL = "Team label";
    public static final String NAME = "Team or participant";
    public static final String CONTACT = "Captain or contact";
    public static final String PHONE = "Contact phone";
    public static final String MEMBERS = "Members (separated by ;)";

    // Fixtures
    public static final String ROUND = "Round";
    public static final String DATE = "Date";
    public static final String TIME = "Time";
    public static final String VENUE = "Venue";
    public static final String BRANCH_A = "Branch A code";
    public static final String LABEL_A = "Team label A";
    public static final String BRANCH_B = "Branch B code";
    public static final String LABEL_B = "Team label B";
    public static final String ASOO_EMAIL = "Asoo Core email (optional)";

    public static final String[] REGISTRATION_COLUMNS = {SPORT, CATEGORY, BRANCH_CODE, YEAR,
            TEAM_LABEL, NAME, CONTACT, PHONE, MEMBERS};
    public static final String[] FIXTURE_COLUMNS = {SPORT, CATEGORY, ROUND, DATE, TIME, VENUE,
            BRANCH_A, LABEL_A, BRANCH_B, LABEL_B, ASOO_EMAIL};

    /** Added to the skipped rows that are saved as a file; not used when it is imported. */
    public static final String REASON = "Reason skipped";

    /** Other headings people use for a column, the clearest first. */
    private static final Map<String, String[]> ALSO = new HashMap<>();
    static {
        ALSO.put(SPORT, new String[]{"sports", "sport name", "game", "games"});
        ALSO.put(CATEGORY, new String[]{"category name", "categories", "sport category",
                "event", "event name", "competition", "division"});
        ALSO.put(BRANCH_CODE, new String[]{"branch", "branch name", "branch and year",
                "branch year", "department", "dept", "course", "stream", "class"});
        ALSO.put(YEAR, new String[]{"year", "year of study", "study year", "yr"});
        ALSO.put(TEAM_LABEL, new String[]{"label", "team no", "team number", "team letter"});
        ALSO.put(NAME, new String[]{"participant", "participant name", "team name",
                "player", "player name", "student", "student name", "name", "full name",
                "name of participant", "name of student", "athlete", "team"});
        ALSO.put(CONTACT, new String[]{"captain", "captain name", "name of captain",
                "team captain", "contact person", "contact name", "leader", "team leader",
                "contact"});
        ALSO.put(PHONE, new String[]{"phone", "phone no", "phone number", "mobile",
                "mobile no", "mobile number", "contact no", "contact number", "whatsapp",
                "whatsapp no", "whatsapp number", "captain phone", "captain contact",
                "captain number", "number", "contact"});
        ALSO.put(MEMBERS, new String[]{"team members", "member names", "members names",
                "players", "player names", "players names", "team players", "squad",
                "participants"});
        ALSO.put(ROUND, new String[]{"round or stage", "stage", "round name", "round no",
                "match round", "phase"});
        ALSO.put(DATE, new String[]{"match date", "fixture date", "date and time",
                "date time"});
        ALSO.put(TIME, new String[]{"match time", "start time", "timing", "start",
                "kick off"});
        ALSO.put(VENUE, new String[]{"ground", "court", "location", "place"});
        ALSO.put(ASOO_EMAIL, new String[]{"asoo core", "asoo email", "asoo", "scorer",
                "scorer email", "assigned to", "email"});
        side(BRANCH_A, LABEL_A, "a", "1");
        side(BRANCH_B, LABEL_B, "b", "2");
    }

    private static void side(String branch, String label, String letter, String number) {
        List<String> branches = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        for (String s : new String[]{letter, number}) {
            branches.addAll(Arrays.asList("branch " + s, "branch code " + s,
                    "branch name " + s, "branch " + s + " name"));
            labels.addAll(Arrays.asList("label " + s, "team " + s + " label", "player " + s,
                    "participant " + s, "player name " + s, "player " + s + " name",
                    "participant name " + s, "participant " + s + " name"));
        }
        for (String s : new String[]{letter, number}) {
            branches.addAll(Arrays.asList("team " + s + " branch", "team " + s, "side " + s));
        }
        ALSO.put(branch, branches.toArray(new String[0]));
        ALSO.put(label, labels.toArray(new String[0]));
    }

    /** What a row cannot do without. Anything else may be missing from the file. */
    private static final List<String> NEEDED = Arrays.asList(SPORT, CATEGORY, BRANCH_CODE,
            ROUND, BRANCH_A, BRANCH_B);

    /** The headings are looked for in this many rows, in case there is a title above. */
    static final int HEADING_ROWS = 10;

    /** More rows than any festival needs; keeps one import short. */
    public static final int MAX_ROWS = 1000;

    /** One row that is not blank. */
    public final class Row {
        /** The row number as Excel shows it: the headings are usually row 1. */
        public final int number;
        private final List<String> cells;

        private Row(int number, List<String> cells) {
            this.number = number;
            this.cells = cells;
        }

        /** The value in a column, "" when the cell is empty. */
        public String get(String column) {
            int index = positions[indexOf(column)];
            return index < 0 || index >= cells.size() ? "" : cells.get(index);
        }

        /** The row as it was read, in the order of the file's own headings. */
        public List<String> cells() {
            return cells;
        }

        /**
         * True when the row is longer than the row of headings: a comma that is not in
         * quotes has moved the values. A column without a heading is not meant by this.
         */
        public boolean hasExtraCells() {
            for (int i = width; i < cells.size(); i++) {
                if (!cells.get(i).isEmpty()) {
                    return true;
                }
            }
            return false;
        }
    }

    public final List<Row> rows = new ArrayList<>();
    /** Headings that the import does not know and therefore does not use. */
    public final List<String> ignoredColumns = new ArrayList<>();
    /** The headings as the file has them. */
    public final List<String> headings;
    private final String[] columns;
    private final int[] positions;
    private final int width;

    /** Refused with ValidationException when the file as a whole cannot be used. */
    public ImportTable(String csv, String[] columns) {
        this.columns = columns;
        List<List<String>> all = CsvReader.parse(csv);
        int first = -1;
        int known = -1;
        for (int i = 0; i < all.size() && i < HEADING_ROWS; i++) {
            if (isBlank(all.get(i)) || isSeparatorLine(all.get(i))) {
                continue;
            }
            int found = 0;
            for (int position : positionsIn(all.get(i))) {
                found += position >= 0 ? 1 : 0;
            }
            // The row that has most of the headings; a title above them has none.
            if (found > known) {
                known = found;
                first = i;
            }
        }
        if (first < 0) {
            throw new ValidationException("This file is empty.");
        }
        headings = all.get(first);
        positions = positionsIn(headings);
        width = headings.size();

        List<Integer> used = new ArrayList<>();
        StringBuilder missing = new StringBuilder();
        for (int i = 0; i < columns.length; i++) {
            used.add(positions[i]);
            if (positions[i] < 0 && NEEDED.contains(columns[i])) {
                missing.append(missing.length() == 0 ? "" : ", ").append(columns[i]);
            }
        }
        if (missing.length() > 0) {
            throw new ValidationException("These columns are missing: " + missing
                    + ".\n\nThe file needs a row of headings above the data. The template "
                    + "shows them.");
        }
        for (int i = 0; i < headings.size(); i++) {
            if (!headings.get(i).isEmpty() && !used.contains(i)
                    && !heading(headings.get(i)).equals(heading(REASON))) {
                ignoredColumns.add(headings.get(i));
            }
        }
        for (int i = first + 1; i < all.size(); i++) {
            if (!isBlank(all.get(i))) {
                rows.add(new Row(i + 1, all.get(i)));
            }
        }
        if (rows.isEmpty()) {
            throw new ValidationException("This file has headings but no rows under them.");
        }
        if (rows.size() > MAX_ROWS) {
            throw new ValidationException("This file has " + rows.size() + " rows. Import at "
                    + "most " + MAX_ROWS + " at a time.");
        }
    }

    private int indexOf(String column) {
        for (int i = 0; i < columns.length; i++) {
            if (columns[i].equals(column)) {
                return i;
            }
        }
        throw new IllegalArgumentException("No such column: " + column);
    }

    /**
     * Where each column stands in a row of headings, -1 when it is missing. The exact
     * names are given out first, so a column "Contact" can only become the phone number
     * when the file has another one for the captain.
     */
    private int[] positionsIn(List<String> row) {
        int[] found = new int[columns.length];
        Arrays.fill(found, -1);
        boolean[] taken = new boolean[row.size()];
        for (int i = 0; i < columns.length; i++) {
            for (int at = 0; at < row.size(); at++) {
                if (!heading(row.get(at)).equals(heading(columns[i]))) {
                    continue;
                }
                if (found[i] >= 0) {
                    throw new ValidationException("The column \"" + columns[i]
                            + "\" appears twice.");
                }
                found[i] = at;
                taken[at] = true;
            }
        }
        for (int i = 0; i < columns.length; i++) {
            String[] others = ALSO.get(columns[i]);
            for (int n = 0; others != null && n < others.length && found[i] < 0; n++) {
                for (int at = 0; at < row.size() && found[i] < 0; at++) {
                    if (!taken[at] && heading(row.get(at)).equals(heading(others[n]))) {
                        found[i] = at;
                        taken[at] = true;
                    }
                }
            }
        }
        return found;
    }

    /** Capitals, spaces, punctuation and a remark in brackets make no difference. */
    private static String heading(String text) {
        return ImportValues.key(text.replaceAll("\\(.*", "")).replace("&", "and")
                .replaceAll("[^\\p{L}\\d]", "");
    }

    private static boolean isBlank(List<String> cells) {
        for (String cell : cells) {
            if (!cell.isEmpty()) {
                return false;
            }
        }
        return true;
    }

    /** Excel understands a first line "sep=;" that names the separator. */
    private static boolean isSeparatorLine(List<String> cells) {
        return cells.get(0).toLowerCase(Locale.ROOT).startsWith("sep=");
    }
}
