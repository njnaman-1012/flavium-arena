package in.flavium.arena;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import in.flavium.arena.imports.NameMatcher;
import in.flavium.arena.model.Branch;
import in.flavium.arena.model.Category;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Names written in different ways: what is recognised, and what has to be asked. */
public class NameMatcherTest {

    private static final List<String> SPORTS = Arrays.asList("8-Ball Pool", "Lawn Tennis",
            "Table Tennis", "Tug of War", "Chess");

    private static List<Category> categories(String... names) {
        List<Category> list = new ArrayList<>();
        for (String name : names) {
            Category c = new Category();
            c.name = name;
            c.type = name.contains("Single") || name.contains("Individual")
                    ? Category.TYPE_INDIVIDUAL : Category.TYPE_TEAM;
            list.add(c);
        }
        return list;
    }

    private static List<Branch> branches(String... codesAndNames) {
        List<Branch> list = new ArrayList<>();
        for (int i = 0; i < codesAndNames.length; i += 2) {
            Branch b = new Branch();
            b.code = codesAndNames[i];
            b.name = codesAndNames[i + 1];
            list.add(b);
        }
        return list;
    }

    private static final List<Branch> CLASSES = branches(
            "CS 1ST", "Computer Science 1st Year", "CS 2ND", "Computer Science 2nd Year",
            "CS 3RD", "Computer Science 3rd Year",
            "CSDS 1ST", "Computer Science Engineering Data Science 1st Year",
            "CSDS 2ND", "Computer Science Engineering Data Science 2nd Year",
            "AIML 2ND", "Artificial Intelligence And Machine Learning 2nd Year",
            "CE 2ND", "Computer Engineering 2nd Year",
            "MBAT 2ND", "MBA Tech. Computer Engineering 2nd Year",
            "IT 2ND", "Information Technology 2nd Year", "ME", "Mechanical Engineering");

    private static void is(String expected, String text, int year) {
        NameMatcher.Result<Branch> result = NameMatcher.branch(text, year, CLASSES);
        assertNotNull(text + " was not recognised", result.match);
        assertEquals(text, expected, result.match.code);
    }

    private static void asks(String text, int year, String... possible) {
        NameMatcher.Result<Branch> result = NameMatcher.branch(text, year, CLASSES);
        assertNull(text + " was guessed", result.match);
        List<String> codes = new ArrayList<>();
        for (Branch b : result.candidates) {
            codes.add(b.code);
        }
        assertEquals(text, Arrays.asList(possible), codes);
    }

    private static String category(String text, String... names) {
        NameMatcher.Result<Category> result = NameMatcher.category(text, categories(names));
        return result.match != null ? result.match.name : "? " + result.candidates.size();
    }

    @Test
    public void branchesAreRecognisedByCodeOrNameWithTheYearInAnyForm() {
        for (String text : new String[]{"CS 2ND", "cs 2nd", "CS2", "CS-2", "CS 2nd Year",
                "Computer Science 2nd Year", "2nd year CS", "computer science second year",
                "C.S. 2nd yr", "CS II", "CS (2nd Year)", "Computer-Science, Year 2", "CS2nd"}) {
            is("CS 2ND", text, 0);
        }
        is("AIML 2ND", "AI & ML 2nd", 0);
        is("AIML 2ND", "Artificial Intelligence & Machine Learning 2", 0);
        is("CSDS 1ST", "CS-DS 1st", 0);
        is("CE 2ND", "Computer Engg. 2nd Year", 0);
        is("ME", "Mechanical", 0);
        is("ME", "ME 3rd", 0);
        // The year may stand in its own column.
        is("CS 3RD", "CS", 3);
        is("CS 1ST", "Computer Science", 1);
    }

    @Test
    public void anUnclearBranchIsAskedAndNeverGuessed() {
        asks("CS", 0, "CS 1ST", "CS 2ND", "CS 3RD");
        asks("Computer 2nd Year", 0, "CS 2ND", "CSDS 2ND", "CE 2ND", "MBAT 2ND");
        asks("CS 4th", 0);
        asks("MBA Tech 2nd", 0, "MBAT 2ND");   // nearly certain is not certain
        asks("XX", 0);
        asks("", 0);
        asks("2nd Year", 0);
    }

    @Test
    public void categoriesAreRecognisedUnlessTwoArePossible() {
        for (String text : new String[]{"Mens", "MEN", "Men's", "men\u2019s team", "Boys",
                "Boys Team", "Team Men", "Men-Team", "Male"}) {
            assertEquals(text, "Men's Team", category(text, "Men's Team", "Women's Team"));
        }
        assertEquals("Women's Team", category("Girls", "Men's Team", "Women's Team"));
        assertEquals("? 2", category("Men", "Men's Team", "Men's Singles"));
        assertEquals("? 1", category("Men", "Men's Singles", "Women's Singles"));
        assertEquals("? 0", category("Men's Team", "Men's Singles", "Women's Singles"));
        assertEquals("? 0", category("Team", "Men", "Women"));
        assertEquals("Boy's Individual", category("Mens singles", "Boy's Individual"));
        assertEquals("Men's 7-a-side", category("mens 7 a side", "Men's 7-a-side",
                "Men's 5-a-side"));
        assertEquals("25m FREESTYLE", category("25 Metre Free style", "25m FREESTYLE",
                "50 m Freestyle"));
        // More detail than the category has: perhaps another category is missing.
        assertEquals("? 0", category("25 m Freestyle Girls", "25m FREESTYLE"));
        assertEquals("? 2", category("100 m", "100 m Boys", "100 m Girls"));
        assertEquals("60-70 kg", category("60-70KG", "50-60kg", "60-70 kg"));
        assertEquals("? 2", category("100 kg", "90-100kg", "100+ Kg"));
        assertEquals("4 \u00D7 25 MEDLEY BOYS", category("4x25 medley men",
                "4 \u00D7 25 MEDLEY BOYS", "4 x 25 m Freestyle Relay"));
    }

    @Test
    public void sportsIgnoreSpacesAndPunctuationButNotSpelling() {
        assertEquals("Table Tennis", NameMatcher.sport("TABLE-TENNIS", SPORTS, s -> s).match);
        assertEquals("Table Tennis", NameMatcher.sport("tabletennis", SPORTS, s -> s).match);
        assertEquals("8-Ball Pool", NameMatcher.sport("8 ball pool", SPORTS, s -> s).match);
        assertEquals(2, NameMatcher.sport("Tennis", SPORTS, s -> s).candidates.size());
        assertNull(NameMatcher.sport("Tennis", SPORTS, s -> s).match);
        assertNull(NameMatcher.sport("Ches", SPORTS, s -> s).match);
        assertEquals("Chess", NameMatcher.nearestFirst("Ches", SPORTS, s -> s).get(0));
        assertEquals("Tug of War", NameMatcher.nearestFirst("Tug war", SPORTS, s -> s).get(0));
    }
}
