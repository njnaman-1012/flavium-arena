package in.flavium.arena.imports;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;

/**
 * Finds the sport, category, branch or team that a name in a file means, although people
 * write it in different ways: "Mens", "Men's Team" and "BOYS TEAM", or "CS 2nd" and
 * "Computer Science 2nd Year".
 *
 * It never decides between two possibilities. A name either means exactly one thing, or
 * the result lists what it could mean and the person is asked. A spelling mistake is not
 * corrected silently either; the nearest names are only put first in the list to choose
 * from. Pure Java, covered by unit tests.
 */
public final class NameMatcher {

    /** The outcome: the one match, or null and the names it could be (possibly none). */
    public static final class Result<T> {
        public final T match;
        public final List<T> candidates;

        private Result(T match, List<T> candidates) {
            this.match = match;
            this.candidates = candidates;
        }

        private static <T> Result<T> of(List<T> found) {
            return found.size() == 1 ? new Result<>(found.get(0), found)
                    : new Result<>(null, found);
        }
    }

    /** How a thing is called. */
    public interface Names<T> {
        String of(T item);
    }

    /** Words that mean the same. They are compared after apostrophes were removed. */
    private static final Map<String, String> SAME = new HashMap<>();
    static {
        same("men", "mens", "man", "mans", "male", "males", "boy", "boys", "gents", "gent");
        same("women", "womens", "woman", "womans", "female", "females", "girl", "girls",
                "lady", "ladies", "ladys");
        same("single", "singles", "individual", "individuals", "solo");
        same("double", "doubles", "pair", "pairs");
        same("team", "teams");
        same("m", "metre", "metres", "meter", "meters", "mtr", "mtrs");
        same("kg", "kgs", "kilo", "kilos", "kilogram", "kilograms");
        same("engineering", "engg", "engineer", "engineers", "engr", "engrg");
        same("dept", "department");
    }

    /** Words that may be left out of a name without changing what it means. */
    private static final List<String> TEAM = Arrays.asList("team", "category", "event");
    private static final List<String> BRANCH = Arrays.asList("engineering", "dept", "branch",
            "of");
    private static final List<String> NONE = Collections.emptyList();
    private static final List<String> ORDINALS = Arrays.asList("first", "second", "third",
            "fourth");
    private static final List<String> ROMAN = Arrays.asList("i", "ii", "iii", "iv");

    private NameMatcher() {
    }

    private static void same(String word, String... others) {
        for (String other : others) {
            SAME.put(other, word);
        }
    }

    // ----- Finding -----

    /** A sport, by its name. */
    public static <T> Result<T> sport(String text, List<T> sports, Names<T> names) {
        return find(text, sports, names, NONE);
    }

    /** A category of one sport. "Men" means "Men's Team" unless there is a "Men's Singles". */
    public static Result<Category> category(String text, List<Category> categories) {
        Result<Category> result = find(text, categories, c -> c.name, TEAM);
        // "Men's Team" cannot mean an individual category that is just called "Men".
        if (result.match != null && !result.match.isTeam() && words(text).contains("team")
                && !words(result.match.name).contains("team")) {
            return new Result<>(null, result.candidates);
        }
        return result;
    }

    /** One of several teams of a branch, by its label, or a participant by name. */
    public static <T> Result<T> entry(String text, List<T> entries, Names<T> names) {
        return find(text, entries, names, TEAM);
    }

    private static <T> Result<T> find(String text, List<T> items, Names<T> names,
                                      List<String> fillers) {
        List<T> exact = new ArrayList<>();
        for (T item : items) {
            if (ImportValues.key(names.of(item)).equals(ImportValues.key(text))) {
                exact.add(item);
            }
        }
        if (!exact.isEmpty()) {
            return Result.of(exact);
        }
        List<String> written = words(text);
        if (written.isEmpty()) {
            return new Result<>(null, new ArrayList<>());
        }
        List<T> equal = new ArrayList<>();
        List<T> similar = new ArrayList<>();
        boolean certain = false;
        for (T item : items) {
            List<String> name = words(names.of(item));
            if (sameWords(written, name) || squash(text).equals(squash(names.of(item)))) {
                equal.add(item);
            }
            boolean core = sameCore(written, name, fillers);
            if (core || containsAll(name, written)) {
                similar.add(item);
                certain |= core;
            }
        }
        if (!equal.isEmpty()) {
            return Result.of(equal);
        }
        // "Men" alone could be the men's team or the men's singles. And when only the
        // singles exist, "Men" may still have meant something that is missing: ask.
        return similar.size() == 1 && certain ? Result.of(similar)
                : new Result<>(null, similar);
    }

    // ----- Branches: a name and a year -----

    /**
     * A branch by its code or name. The year may be written in many ways (2nd, 2, second
     * year, II) or stand in a column of its own: "year" is that column, 0 when empty.
     */
    public static Result<Branch> branch(String text, int year, List<Branch> branches) {
        List<Branch> exact = new ArrayList<>();
        for (Branch b : branches) {
            String key = ImportValues.key(text);
            if (ImportValues.key(b.code).equals(key) || ImportValues.key(b.name).equals(key)) {
                exact.add(b);
            }
        }
        if (!exact.isEmpty()) {
            return Result.of(exact);
        }
        Parts written = new Parts(text);
        if (written.words.isEmpty()) {
            return new Result<>(null, new ArrayList<>());
        }
        int wanted = written.year != 0 ? written.year : year;
        List<Branch> equal = new ArrayList<>();
        List<Branch> similar = new ArrayList<>();
        boolean certain = false;
        // First the branches that say this year themselves, then those without a year.
        for (int pass = 0; pass < 2 && equal.isEmpty() && similar.isEmpty(); pass++) {
            for (Branch b : branches) {
                Parts code = new Parts(b.code);
                Parts name = new Parts(b.name);
                int of = name.year != 0 ? name.year : code.year;
                if (wanted != 0 && of != (pass == 0 ? wanted : 0)) {
                    continue;
                }
                if (written.sameAs(code) || written.sameAs(name)) {
                    equal.add(b);
                }
                boolean core = sameCore(written.words, name.words, BRANCH);
                if (core || containsAll(name.words, written.words)) {
                    similar.add(b);
                    certain |= core;
                }
            }
        }
        if (!equal.isEmpty()) {
            return Result.of(equal);
        }
        return similar.size() == 1 && certain ? Result.of(similar)
                : new Result<>(null, similar);
    }

    /** The year from 1 to 4 that a branch in a file mentions ("CS 2nd", "IT-3"), or 0. */
    public static int yearIn(String text) {
        return new Parts(text).year;
    }

    /** A branch name taken apart: "CS 2nd Year" is the word "cs" and the year 2. */
    private static final class Parts {
        final List<String> words = new ArrayList<>();
        final int year;

        Parts(String text) {
            List<String> all = words(text);
            List<String> rest = new ArrayList<>();
            boolean saysYear = all.contains("year") || all.contains("yr")
                    || all.contains("years");
            int found = 0;
            boolean unclear = false;
            for (int i = 0; i < all.size(); i++) {
                String word = all.get(i);
                int number = 0;
                if (word.matches("[1-4]")) {
                    number = Integer.parseInt(word);
                } else if (ORDINALS.contains(word)) {
                    number = ORDINALS.indexOf(word) + 1;
                } else if (ROMAN.contains(word) && i > 0
                        && (saysYear || i == all.size() - 1 && !word.equals("i"))) {
                    number = ROMAN.indexOf(word) + 1;
                }
                if (number != 0) {
                    unclear |= found != 0 && found != number;
                    found = number;
                    if (i + 1 < all.size() && all.get(i + 1).matches("st|nd|rd|th")) {
                        i++;
                    }
                } else if (!word.equals("year") && !word.equals("yr")
                        && !word.equals("years")) {
                    rest.add(word);
                }
            }
            year = unclear ? 0 : found;
            words.addAll(unclear ? all : rest);
        }

        boolean sameAs(Parts other) {
            return !other.words.isEmpty() && (sameWords(words, other.words)
                    || join(words).equals(join(other.words)));
        }
    }

    // ----- The nearest names first -----

    /** All items, those most like the text first, for a list to choose from. */
    public static <T> List<T> nearestFirst(String text, List<T> items, Names<T> names) {
        List<T> sorted = new ArrayList<>(items);
        Map<T, Double> likeness = new HashMap<>();
        for (T item : items) {
            likeness.put(item, likeness(text, names.of(item)));
        }
        // A stable sort: equally good names stay in their usual order.
        Collections.sort(sorted, (a, b) -> Double.compare(likeness.get(b), likeness.get(a)));
        return sorted;
    }

    /** True when one text could be the other with a spelling mistake or a word less. */
    public static boolean isSimilar(String a, String b) {
        return likeness(a, b) >= 0.8;
    }

    /** From 0 (nothing in common) to 2: shared words, and letters that agree. */
    static double likeness(String a, String b) {
        List<String> left = words(a);
        List<String> right = words(b);
        int shared = 0;
        for (String word : left) {
            shared += right.contains(word) ? 1 : 0;
        }
        String x = join(left);
        String y = join(right);
        int longest = Math.max(x.length(), y.length());
        return longest == 0 ? 0 : 2.0 * shared / (left.size() + right.size())
                + 1 - (double) distance(x, y) / longest;
    }

    /** How many letters have to be changed to turn one text into the other. */
    private static int distance(String a, String b) {
        int[] row = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) {
            row[j] = j;
        }
        for (int i = 1; i <= a.length(); i++) {
            int diagonal = row[0];
            row[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int above = row[j];
                row[j] = Math.min(Math.min(row[j], row[j - 1]) + 1,
                        diagonal + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
                diagonal = above;
            }
        }
        return row[b.length()];
    }

    // ----- Words -----

    /**
     * The words of a name in one spelling: small letters, no punctuation, "25m" taken
     * apart into 25 and m, and words that mean the same replaced by one of them.
     */
    static List<String> words(String text) {
        String t = ImportValues.key(text).replace("'", "").replace("`", "")
                .replace('\u00D7', 'x')
                .replaceAll("(?<=\\d)\\s*\\+", " plus ")
                .replaceAll("(?<=\\d)(?=\\p{L})|(?<=\\p{L})(?=\\d)", " ")
                .replaceAll("[^\\p{L}\\p{M}\\d]+", " ").trim();
        List<String> words = new ArrayList<>();
        for (String word : t.split(" ")) {
            if (!word.isEmpty() && !word.equals("and")) {
                words.add(SAME.containsKey(word) ? SAME.get(word) : word);
            }
        }
        return words;
    }

    /**
     * A name without any spaces and punctuation, so "Table-Tennis" is "TableTennis".
     * Numbers stay apart: 1 and 11 is not 11 and 1.
     */
    public static String squash(String text) {
        return join(words(text));
    }

    private static String join(List<String> words) {
        StringBuilder all = new StringBuilder();
        for (String word : words) {
            if (all.length() > 0 && Character.isDigit(all.charAt(all.length() - 1))
                    && Character.isDigit(word.charAt(0))) {
                all.append('-');
            }
            all.append(word);
        }
        return all.toString();
    }

    /** The same words, in any order. */
    private static boolean sameWords(List<String> a, List<String> b) {
        List<String> x = new ArrayList<>(a);
        List<String> y = new ArrayList<>(b);
        Collections.sort(x);
        Collections.sort(y);
        return x.equals(y);
    }

    private static boolean sameCore(List<String> a, List<String> b, List<String> fillers) {
        List<String> x = new ArrayList<>(a);
        List<String> y = new ArrayList<>(b);
        x.removeAll(fillers);
        y.removeAll(fillers);
        return !x.isEmpty() && sameWords(x, y);
    }

    private static boolean containsAll(List<String> name, List<String> written) {
        List<String> left = new ArrayList<>(name);
        for (String word : written) {
            if (!left.remove(word)) {
                return false;
            }
        }
        return true;
    }
}
