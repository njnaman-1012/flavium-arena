package in.flavium.arena.imports;

import java.util.ArrayList;
import java.util.List;

/**
 * What an import would do (the preview) or has done, row by row. Nothing is ever saved
 * while a single row has an error.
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

        public void error(String message) {
            state = State.ERROR;
            messages.add(message);
        }

        public void duplicate(String reason) {
            state = State.DUPLICATE;
            messages.add(reason);
        }
    }

    public final Kind kind;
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

    /** "12 registrations", "1 fixture". */
    public String amount(int count) {
        String one = kind == Kind.REGISTRATIONS ? "registration" : "fixture";
        return count + " " + one + (count == 1 ? "" : "s");
    }
}
