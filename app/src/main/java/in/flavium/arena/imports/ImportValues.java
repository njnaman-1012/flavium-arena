package in.flavium.arena.imports;

import java.util.Arrays;
import java.util.List;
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
            Pattern.compile("(\\d{1,2})(?:st|nd|rd|th)?[-/. ]*(?:of )?([a-z]{3})[a-z]*"
                    + "[-/. ,']+(\\d{4}|\\d{2})");
    private static final Pattern MONTH_FIRST =
            Pattern.compile("([a-z]{3})[a-z]*[-/. ]*(\\d{1,2})(?:st|nd|rd|th)?[-/. ,]+(\\d{4})");
    /** A time that Excel, or a column "Date and time", has put behind the date. */
    private static final Pattern DATE_THEN_TIME = Pattern.compile("(.*?\\d)(?:\\s*,\\s*|\\s+|t)"
            + "(?:at )?(\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2}(?:\\.\\d+)?)?\\s*(?:[ap]\\.?m\\.?)?"
            + "|\\d{1,2}\\s*[ap]\\.?m\\.?)");
    private static final Pattern CLOCK =
            Pattern.compile("(\\d{1,2})(?:[:.](\\d{2}))?(?:[:.]\\d{2}(?:\\.\\d+)?)?\\s*(am|pm)?");
    private static final Pattern YEAR =
            Pattern.compile("(?:(?:year|yr) )?([1-4])(?:\\.0)?(?:st|nd|rd|th)?(?: ?(?:year|yr))?");
    private static final List<String> UNDECIDED = Arrays.asList("", "tbd", "tba", "tbc",
            "to be declared", "to be decided", "to be announced", "to be confirmed",
            "not decided", "not decided yet", "undecided", "-", "--", "?", "na", "n/a", "nil",
            "none");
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

    /** "3", "Year 3", "3rd year", "III" or "third year" is 3. Anything else is 0. */
    public static int year(String text) {
        String t = key(text).replace('-', ' ').replace(".", text.endsWith(".0") ? "." : "")
                .replaceAll("^(year|yr)(?=\\d)", "$1 ").replaceAll("\\bfirst\\b|\\bi\\b", "1")
                .replaceAll("\\bsecond\\b|\\bii\\b", "2").replaceAll("\\bthird\\b|\\biii\\b", "3")
                .replaceAll("\\bfourth\\b|\\biv\\b", "4").trim();
        Matcher m = YEAR.matcher(t);
        return m.matches() ? Integer.parseInt(m.group(1)) : 0;
    }

    /**
     * A date as yyyy-MM-dd. Excel rewrites dates in the style of the computer, so
     * 15-01-2027, 15/1/2027 and 15-Jan-27 are understood too. The day always comes
     * before the month, as is usual in India. A weekday before it and a time behind it
     * make no difference.
     */
    public static String date(String text) {
        String t = key(text);
        Matcher withTime = DATE_THEN_TIME.matcher(t);
        if (withTime.matches()) {
            t = withTime.group(1);
        }
        t = t.replaceAll("^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[ ,.]+", "")
                .replaceAll("\\s*([-/.])\\s*", "$1");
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
            return date(m.group(3), month(m.group(2)), m.group(1));
        }
        m = MONTH_FIRST.matcher(t);
        if (m.matches()) {
            return date(m.group(3), month(m.group(1)), m.group(2));
        }
        return null;
    }

    /** The number of a month; "0", which is never a valid date, for another word. */
    private static String month(String name) {
        return String.valueOf(Arrays.asList(MONTHS).indexOf(name) + 1);
    }

    /** The time behind a date in one cell, "" when there is none (midnight counts as none). */
    public static String timeBehindDate(String text) {
        Matcher m = DATE_THEN_TIME.matcher(key(text));
        String time = m.matches() && date(text) != null ? time(m.group(2)) : "";
        return time == null || time.equals("00:00") ? "" : time;
    }

    private static String date(String year, String month, String day) {
        int y = Integer.parseInt(year);
        String date = String.format(Locale.US, "%04d-%02d-%02d", y < 100 ? 2000 + y : y,
                Integer.parseInt(month), Integer.parseInt(day));
        return DateUtil.isValidDate(date) ? date : null;
    }

    /** The date of a fixture: as above, or DATE_TBD when it is empty or says so. */
    public static String matchDate(String text) {
        return isUndecided(text) ? Match.DATE_TBD : date(text);
    }

    private static boolean isUndecided(String text) {
        return UNDECIDED.contains(key(text).replace(".", ""));
    }

    /**
     * A time as HH:mm, also from "9:30", "4:30 p.m.", "4 PM", "1630 hrs" and "16:30:00".
     * "" and TBD give "". A lone "4" is not understood: it could be morning or afternoon.
     */
    public static String time(String text) {
        if (isUndecided(text)) {
            return "";
        }
        String t = key(text).replaceAll("([ap])\\.?\\s?m\\.?$", "$1m")
                .replaceAll("\\s*(hrs|hours|hour|hr|h)\\.?$", "").replaceAll("\\s*([:.])\\s*", "$1")
                .replaceAll("^(\\d{1,2})(\\d{2})(?=$|\\s*[ap]m$)", "$1:$2");
        if (t.equals("noon")) {
            return "12:00";
        }
        Matcher m = CLOCK.matcher(t);
        if (!m.matches()) {
            return null;
        }
        if (m.group(2) == null && m.group(3) == null) {
            return null;
        }
        int hour = Integer.parseInt(m.group(1));
        if (m.group(3) != null) {
            if (hour < 1 || hour > 12) {
                return null;
            }
            hour = hour % 12 + ("pm".equals(m.group(3)) ? 12 : 0);
        }
        String time = String.format(Locale.US, "%02d:%s", hour,
                m.group(2) == null ? "00" : m.group(2));
        return DateUtil.isValidTime(time) ? time : null;
    }

    /** True for 01:00 to 05:59 written without "am": probably the afternoon was meant. */
    public static boolean isOddlyEarly(String written, String time) {
        return time != null && time.compareTo("01:00") >= 0 && time.compareTo("06:00") < 0
                && !key(written).matches(".*a\\.?\\s?m\\.?$");
    }

    /** True for a text that can only be a phone number. */
    public static boolean isPhone(String text) {
        return text.matches("[+(]?[\\d][\\d ()+-]{6,}");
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
