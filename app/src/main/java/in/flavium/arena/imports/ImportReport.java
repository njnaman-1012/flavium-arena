package in.flavium.arena.imports;

import java.util.ArrayList;
import java.util.List;

import in.flavium.arena.export.Csv;

/**
 * What an import would do (the preview) or has done, row by row. Rows with an error and
 * duplicates are skipped; the other rows are imported. The names in the file that are not
 * written exactly as in the app are listed too, with what each was taken for.
 */
public class ImportReport {

    public enum Kind { REGISTRATIONS, FIXTURES }

    public enum State {
        /** The row is new and will be (or was) added. */
        NEW,
        /** The festival, or an earlier row of the file, already has it: left out. */
        DUPLICATE,
        /** The row is wrong; the messages say why. */
        ERROR
    }

    public static class Row {
        /** The row number as Excel shows it. */
        public int number;
        public State state = State.NEW;
        /** The team, participant or fixture, as far as it could be recognised. */
        public String title = "";
        public String detail = "";
        /** Every problem of an ERROR row, the reason of a DUPLICATE, or a remark. */
        public final List<String> messages = new ArrayList<>();
        /** The values of the row in the file, for saving the skipped rows. */
        public List<String> cells = new ArrayList<>();
        /** After the deadline of its category. Such a row may be imported all the same. */
        public boolean late;

        public void error(String message) {
            state = State.ERROR;
            messages.add(message);
        }

        public void duplicate(String reason) {
            state = State.DUPLICATE;
            messages.add(reason);
        }
    }

    /** What a name in the file stands for. */
    public enum NameKind { SPORT, CATEGORY, BRANCH, ENTRY }

    public static class Option {
        public final String id;
        public final String label;

        public Option(String id, String label) {
            this.id = id;
            this.label = label;
        }
    }

    /** A name that was not found exactly. One answer counts for every row that has it. */
    public static class Name {
        public NameKind kind;
        /** Identifies the name in ImportOptions.choices. */
        public String key;
        /** As it is written in the file. */
        public String written = "";
        /** Where it belongs: the sport of a category, the category of a team. */
        public String place = "";
        /** The sport of a category, for adding the category. */
        public String sportId;
        /** What it was taken for, or null while the person has to choose. */
        public String meaning;
        /** What to tell a row with this name while it is open. */
        public String problem = "";
        /** True when a person chose the meaning, false when it was recognised. */
        public boolean chosen;
        /** How many names the text could stand for; they are first in the options. */
        public int possible;
        /** What can be chosen, the most similar first. */
        public final List<Option> options = new ArrayList<>();
        public int rows;
        /** The row that was counted last, so a row is not counted twice. */
        public int lastRow;
        /** The smallest and largest number of members in these rows; 0 when none. */
        public int fewest;
        public int most;

        public boolean isOpen() {
            return meaning == null;
        }
    }

    public final Kind kind;
    public final List<Name> names = new ArrayList<>();
    /** The headings of the file, for saving the skipped rows. */
    public List<String> headings = new ArrayList<>();
    public final List<Row> rows = new ArrayList<>();
    /** Remarks about the file as a whole. */
    public final List<String> notes = new ArrayList<>();
    /** True only when the rows marked NEW have really been stored. */
    public boolean saved;

    public ImportReport(Kind kind) {
        this.kind = kind;
    }

    public int count(State state) {
        int count = 0;
        for (Row row : rows) {
            if (row.state == state) {
                count++;
            }
        }
        return count;
    }

    public boolean hasErrors() {
        return count(State.ERROR) > 0;
    }

    /** Rows after the deadline, whether they are imported or not. */
    public int lateRows() {
        int count = 0;
        for (Row row : rows) {
            count += row.late ? 1 : 0;
        }
        return count;
    }

    public int openNames() {
        int count = 0;
        for (Name name : names) {
            count += name.isOpen() ? 1 : 0;
        }
        return count;
    }

    /** "Import 56 rows, skip 53". */
    public String action() {
        int added = count(State.NEW);
        int skipped = rows.size() - added;
        return "Import " + added + (added == 1 ? " row" : " rows")
                + (skipped == 0 ? "" : ", skip " + skipped);
    }

    /** What the person saw, to make sure that exactly this is saved and nothing else. */
    public String fingerprint() {
        StringBuilder text = new StringBuilder();
        for (Row row : rows) {
            text.append(row.number).append(row.state).append(row.title).append('|')
                    .append(row.detail).append('\n');
        }
        return text.toString();
    }

    /**
     * The skipped rows as a CSV file: the columns of the file, and the reason at the end.
     * It can be corrected and imported again. Rows with an error stand first, because a
     * duplicate needs no correction.
     */
    public String skippedRows() {
        int width = headings.size();
        for (Row row : rows) {
            width = row.state == State.NEW ? width : Math.max(width, row.cells.size());
        }
        // A file that was saved here before already has the column for the reason.
        int reason = -1;
        for (int i = 0; i < headings.size(); i++) {
            if (ImportValues.key(headings.get(i)).equals(ImportValues.key(ImportTable.REASON))) {
                reason = i;
            }
        }
        Csv csv = new Csv();
        csv.row(skippedLine(headings, width, reason, ImportTable.REASON));
        for (State state : new State[]{State.ERROR, State.DUPLICATE}) {
            for (Row row : rows) {
                if (row.state == state) {
                    StringBuilder why = new StringBuilder("Row " + row.number + ": ");
                    for (int i = 0; i < row.messages.size(); i++) {
                        why.append(i == 0 ? "" : " ").append(row.messages.get(i));
                    }
                    csv.row(skippedLine(row.cells, width, reason, why.toString()));
                }
            }
        }
        return csv.toString();
    }

    private static Object[] skippedLine(List<String> cells, int width, int reason, String why) {
        List<Object> line = new ArrayList<>();
        for (int i = 0; i < width; i++) {
            if (i != reason) {
                line.add(i < cells.size() ? cells.get(i) : "");
            }
        }
        line.add(why);
        return line.toArray();
    }

    /** "12 registrations", "1 fixture". */
    public String amount(int count) {
        String one = kind == Kind.REGISTRATIONS ? "registration" : "fixture";
        return count + " " + one + (count == 1 ? "" : "s");
    }
}
