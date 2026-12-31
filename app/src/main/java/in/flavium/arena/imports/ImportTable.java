package in.flavium.arena.imports;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import in.flavium.arena.data.ValidationException;

/**
 * A CSV file whose headings have been recognised: each row can be asked for its value in
 * a named column. The columns may be in any order. Pure Java, covered by unit tests.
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

        /** True when a value stands to the right of the last heading. */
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
    private final String[] columns;
    private final int[] positions;
    private final int width;

    /** Refused with ValidationException when the file as a whole cannot be used. */
    public ImportTable(String csv, String[] columns) {
        this.columns = columns;
        this.positions = new int[columns.length];
        java.util.Arrays.fill(positions, -1);

        List<List<String>> all = CsvReader.parse(csv);
        int first = 0;
        while (first < all.size() && (isBlank(all.get(first)) || isSeparatorLine(all.get(first)))) {
            first++;
        }
        if (first == all.size()) {
            throw new ValidationException("This file is empty.");
        }
        List<String> headings = all.get(first);
        int lastHeading = 0;
        for (int i = 0; i < headings.size(); i++) {
            if (headings.get(i).isEmpty()) {
                continue;
            }
            lastHeading = i + 1;
            int known = find(headings.get(i));
            if (known < 0) {
                ignoredColumns.add(headings.get(i));
            } else if (positions[known] >= 0) {
                throw new ValidationException("The column \"" + columns[known]
                        + "\" appears twice.");
            } else {
                positions[known] = i;
            }
        }
        width = lastHeading;
        StringBuilder missing = new StringBuilder();
        for (int i = 0; i < columns.length; i++) {
            if (positions[i] < 0 && !columns[i].contains("(optional)")) {
                missing.append(missing.length() == 0 ? "" : ", ").append(columns[i]);
            }
        }
        if (missing.length() > 0) {
            throw new ValidationException("These columns are missing: " + missing
                    + ".\n\nDownload the template and keep its first row as it is.");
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

    private int find(String heading) {
        for (int i = 0; i < columns.length; i++) {
            if (heading(columns[i]).equals(heading(heading))) {
                return i;
            }
        }
        return -1;
    }

    /** Capitals, spaces and a remark in brackets make no difference in a heading. */
    private static String heading(String text) {
        return ImportValues.key(text.replaceAll("\\(.*", "")).toLowerCase(Locale.ROOT);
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
