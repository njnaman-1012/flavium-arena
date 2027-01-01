package in.flavium.arena.imports;

import java.util.HashMap;
import java.util.Map;

/** What the person decided about an import, next to the file itself. */
public class ImportOptions {

    /** False for a preview: the file is checked and nothing is stored. */
    public boolean save;
    /** Registrations are stored as approved instead of pending. */
    public boolean approve;
    /** Registrations are accepted although the deadline of their category has passed. */
    public boolean evenIfLate;
    /** What names in the file stand for: ImportReport.Name.key, and the id that was chosen. */
    public final Map<String, String> choices = new HashMap<>();
    /**
     * The fingerprint of the preview. Nothing is saved when the result would now be a
     * different one, because the festival has changed since. Null saves in any case.
     */
    public String seen;
}
