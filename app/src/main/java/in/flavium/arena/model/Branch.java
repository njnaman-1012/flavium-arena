package in.flavium.arena.model;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A college branch (department). Teams compete on behalf of a branch. */
public class Branch {

    private static final Pattern YEAR_IN_NAME = Pattern.compile("(?<![a-z0-9])(?:"
            + "([1-4])\\s*(?:st|nd|rd|th)[\\s-]*(?:year|yr)"
            + "|(first|second|third|fourth)[\\s-]*(?:year|yr)"
            + "|(?:year|yr)[\\s-]*([1-4]))(?![a-z0-9])");
    private static final String WORDS = "first second third fourth";

    public String id;
    public String name;
    /** Short form shown where space is tight, for example "CE". */
    public String code;
    public boolean active = true;

    /** The academic year that the name of this branch contains, or 0. */
    public int yearInName() {
        return yearInName(name);
    }

    /**
     * Some festivals keep one branch per class, for example "Computer Science 2nd Year".
     * The academic year then follows from the branch: 2 here. 0 when the name has no
     * year from 1 to 4, or names more than one.
     */
    public static int yearInName(String name) {
        if (name == null) {
            return 0;
        }
        Matcher m = YEAR_IN_NAME.matcher(name.toLowerCase(Locale.ROOT));
        int year = 0;
        while (m.find()) {
            int found = m.group(2) != null
                    ? java.util.Arrays.asList(WORDS.split(" ")).indexOf(m.group(2)) + 1
                    : Integer.parseInt(m.group(1) != null ? m.group(1) : m.group(3));
            if (year != 0 && year != found) {
                return 0;
            }
            year = found;
        }
        return year;
    }
}
