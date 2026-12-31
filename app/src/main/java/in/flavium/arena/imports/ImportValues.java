package in.flavium.arena.imports;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import in.flavium.arena.model.Match;
import in.flavium.arena.util.DateUtil;

/**
 * Turns what people (and Excel) write in a cell into the form the app stores. A method
 * returns null when the text cannot be understood. Pure Java, covered by unit tests.
 */
public final class ImportValues {

    private static final String[] MONTHS = {"jan", "feb", "mar", "apr", "may", "jun", "jul",
            "aug", "sep", "oct", "nov", "dec"};
    private static final Pattern YEAR_FIRST =
            Pattern.compile("(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})");
    private static final Pattern DAY_FIRST =
            Pattern.compile("(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})");
    private static final Pattern MONTH_NAME =
            Pattern.compile("(\\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/. ,]+(\\d{4}|\\d{2})");
    private static final Pattern CLOCK =
            Pattern.compile("(\\d{1,2})[:.](\\d{2})(?::\\d{2})?\\s*(am|pm)?");
    private static final Pattern YEAR =
            Pattern.compile("(?:year\\s*)?([1-4])(?:st|nd|rd|th)?(?:\\s*year)?");
    private static final Pattern YEAR_THEN_LABEL =
            Pattern.compile("year\\s*([1-4])(?!\\d)(?:\\s*[-,:]?\\s*\\(?(.*?)\\)?)?");

    private ImportValues() {
    }

    /**
     * A name in the form used for comparing: capitals, repeated spaces and the curly
     * quotes and long dashes that Excel and Word put in make no difference.
     */
    public static String key(String text) {
        return text == null ? "" : text.replace('\u2019', '\'').replace('\u2018', '\'')
                .replace('\u2013', '-').replace('\u2014', '-').replace('\u00A0', ' ')
                .trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    /** "3", "Year 3", "3rd" or "3rd year" is 3. Anything else is 0. */
    public static int year(String text) {
        Matcher m = YEAR.matcher(key(text));
        return m.matches() ? Integer.parseInt(m.group(1)) : 0;
    }

    /**
     * A date as yyyy-MM-dd. Excel rewrites dates in the style of the computer, so
     * 15-01-2027, 15/1/2027 and 15-Jan-27 are understood too. The day always comes
     * before the month, as is usual in India.
     */
    public static String date(String text) {
        String t = key(text);
        // Excel may add a midnight time to a date.
        t = t.replaceAll("\\s+0{1,2}:00(:00)?$", "");
        Matcher m = YEAR_FIRST.matcher(t);
        if (m.matches()) {
            return date(m.group(1), m.group(2), m.group(3));
        }
        m = DAY_FIRST.matcher(t);
        if (m.matches()) {
            return date(m.group(3), m.group(2), m.group(1));
        }
        m = MONTH_NAME.matcher(t);
        if (m.matches()) {
            for (int i = 0; i < MONTHS.length; i++) {
                if (MONTHS[i].equals(m.group(2))) {
                    return date(m.group(3), String.valueOf(i + 1), m.group(1));
                }
            }
        }
        return null;
    }

    private static String date(String year, String month, String day) {
        int y = Integer.parseInt(year);
        String date = String.format(Locale.US, "%04d-%02d-%02d", y < 100 ? 2000 + y : y,
                Integer.parseInt(month), Integer.parseInt(day));
        return DateUtil.isValidDate(date) ? date : null;
    }

    /** The date of a fixture: as above, or DATE_TBD when it is empty or says so. */
    public static String matchDate(String text) {
        String t = key(text).toLowerCase(Locale.ROOT).replace(".", "");
        return t.isEmpty() || t.equals("tbd") || t.equals("to be declared")
                || t.equals("to be decided") ? Match.DATE_TBD : date(text);
    }

    /** A time as HH:mm, also from "9:30", "4:30 PM" and "16:30:00". "" stays "". */
    public static String time(String text) {
        String t = key(text);
        if (t.isEmpty()) {
            return "";
        }
        Matcher m = CLOCK.matcher(t);
        if (!m.matches()) {
            return null;
        }
        int hour = Integer.parseInt(m.group(1));
        if (m.group(3) != null) {
            if (hour < 1 || hour > 12) {
                return null;
            }
            hour = hour % 12 + ("pm".equals(m.group(3)) ? 12 : 0);
        }
        String time = String.format(Locale.US, "%02d:%s", hour, m.group(2));
        return DateUtil.isValidTime(time) ? time : null;
    }

    /** Excel turns a long number into 9.87654E+09, and then the digits are lost. */
    public static boolean isDamagedNumber(String text) {
        return text.matches("(?i)\\d([.,]\\d+)?e\\+?\\d+");
    }

    /**
     * "Year 3" or "Year 3 Team B" in a Team label cell of a fixture: which of a branch's
     * teams is meant. Returns {year, label}, or null when the text does not start with
     * a year.
     */
    public static String[] yearAndLabel(String text) {
        Matcher m = YEAR_THEN_LABEL.matcher(key(text));
        if (!m.matches()) {
            return null;
        }
        return new String[]{m.group(1), m.group(2) == null ? "" : m.group(2).trim()};
    }
}
