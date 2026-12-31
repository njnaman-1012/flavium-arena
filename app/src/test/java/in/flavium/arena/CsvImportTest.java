package in.flavium.arena;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import in.flavium.arena.data.ValidationException;
import in.flavium.arena.export.Csv;
import in.flavium.arena.imports.CsvReader;
import in.flavium.arena.imports.ImportTable;
import in.flavium.arena.imports.ImportValues;

import org.junit.Test;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/** Reading a CSV file and the values in it. Runs on the computer. */
public class CsvImportTest {

    private static final String FIXTURE_HEADINGS = "Sport,Category,Round,Date,Time,Venue,"
            + "Branch A code,Team label A,Branch B code,Team label B";

    private static void refused(String expected, Runnable action) {
        try {
            action.run();
            fail("Expected a refusal");
        } catch (ValidationException e) {
            assertTrue(e.getMessage(), e.getMessage().contains(expected));
        }
    }

    // ----- The file -----

    @Test
    public void quotedCellsKeepCommasQuotesAndLineBreaks() {
        List<List<String>> rows = CsvReader.parse(
                "a,\"Rao, Asha\",\"The \"\"A\"\" team\"\r\n\"one\ntwo\",,  spaced  \r\n");
        assertEquals(2, rows.size());
        assertEquals(Arrays.asList("a", "Rao, Asha", "The \"A\" team"), rows.get(0));
        assertEquals(Arrays.asList("one\ntwo", "", "spaced"), rows.get(1));
        // The last line may lack a line break, and a quote inside a word is a letter.
        assertEquals(Arrays.asList("x", "6\" pipe"), CsvReader.parse("x,6\" pipe").get(0));
        refused("Row 2", () -> CsvReader.parse("a,b\n\"never closed,b\n"));
    }

    @Test
    public void excelFilesAreReadInTheirCharacterSet() {
        byte[] utf8 = "\uFEFFSport,Zoë".getBytes(StandardCharsets.UTF_8);
        assertEquals("Sport,Zoë", CsvReader.decode(utf8));
        byte[] windows = "Men\u2019s,Zoë".getBytes(Charset.forName("windows-1252"));
        assertEquals("Men\u2019s,Zoë", CsvReader.decode(windows));
        refused("zip file, not an Excel", () -> CsvReader.decode(new byte[]{'P', 'K', 3, 4}));
        refused("old Excel file", () -> CsvReader.decode(
                new byte[]{(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0}));
        refused("larger than 2 MB", () ->
                CsvReader.decode(new byte[CsvReader.MAX_BYTES + 1]));
        refused("not an Excel or CSV", () -> CsvReader.decode(new byte[]{'a', 0, 'b'}));
    }

    @Test
    public void otherSeparatorsAreRecognisedFromTheHeadings() {
        assertEquals(Arrays.asList("a", "b", "c"), CsvReader.parse("a;b;c\n1;2;3").get(0));
        assertEquals(Arrays.asList("a", "b"), CsvReader.parse("a\tb\n1\t2").get(0));
        // The ; in the heading of the members is not a separator.
        String template = new Csv().row((Object[]) ImportTable.REGISTRATION_COLUMNS).toString();
        assertEquals(Arrays.asList(ImportTable.REGISTRATION_COLUMNS),
                CsvReader.parse(template).get(0));
    }

    @Test
    public void whatTheAppDownloadsIsReadBackUnchanged() {
        String file = new Csv().row("+91 90000", "=cmd", "Rao, Asha").toString();
        assertEquals(Arrays.asList("+91 90000", "=cmd", "Rao, Asha"),
                CsvReader.parse(file).get(0));
    }

    // ----- Headings and rows -----

    @Test
    public void rowsKeepTheirExcelNumbersAndBlankOnesAreLeftOut() {
        ImportTable table = new ImportTable(FIXTURE_HEADINGS + "\n"
                + "Football,Sevens\n"
                + ",,,,,,,,,\n"
                + "\n"
                + "Chess,Open\n", ImportTable.FIXTURE_COLUMNS);
        assertEquals(2, table.rows.size());
        assertEquals(2, table.rows.get(0).number);
        assertEquals(5, table.rows.get(1).number);
        assertEquals("Chess", table.rows.get(1).get(ImportTable.SPORT));
        // A short row and a missing optional column simply give empty values.
        assertEquals("", table.rows.get(1).get(ImportTable.VENUE));
        assertEquals("", table.rows.get(1).get(ImportTable.ASOO_EMAIL));
    }

    @Test
    public void headingsMayMoveAndChangeCapitalsButNotBeMissing() {
        ImportTable table = new ImportTable("Asoo core EMAIL,remarks,team  label b,"
                + "Branch B code,Team label A,Branch A code,Venue,Time,Date,Round,Category,"
                + "sport\nme@x.in,hello,,,,,,,,,,Football\n", ImportTable.FIXTURE_COLUMNS);
        assertEquals("me@x.in", table.rows.get(0).get(ImportTable.ASOO_EMAIL));
        assertEquals("Football", table.rows.get(0).get(ImportTable.SPORT));
        assertEquals(Arrays.asList("remarks"), table.ignoredColumns);

        refused("missing: Round, Date", () -> new ImportTable("Sport,Category,Time,Venue,"
                + "Branch A code,Team label A,Branch B code,Team label B\nx",
                ImportTable.FIXTURE_COLUMNS));
        refused("appears twice", () -> new ImportTable(FIXTURE_HEADINGS + ",Sport\nx",
                ImportTable.FIXTURE_COLUMNS));
        refused("empty", () -> new ImportTable("\n\n", ImportTable.FIXTURE_COLUMNS));
        refused("no rows", () -> new ImportTable(FIXTURE_HEADINGS + "\n,,\n",
                ImportTable.FIXTURE_COLUMNS));
    }

    @Test
    public void anUnquotedCommaIsNoticed() {
        ImportTable table = new ImportTable(FIXTURE_HEADINGS + "\n"
                + "a,b,c,d,e,f,g,h,i,j,,\n"
                + "a,b,c,d,e,f,g,h,i,j,extra\n", ImportTable.FIXTURE_COLUMNS);
        assertFalse(table.rows.get(0).hasExtraCells());
        assertTrue(table.rows.get(1).hasExtraCells());
    }

    // ----- Values -----

    @Test
    public void datesAreUnderstoodInTheStylesExcelUsesWithTheDayFirst() {
        for (String text : new String[]{"2027-01-05", "05-01-2027", "5/1/2027", "05.01.27",
                "2027/1/5", "5-Jan-27", "05 January 2027", "05-01-2027 00:00"}) {
            assertEquals(text, "2027-01-05", ImportValues.date(text));
        }
        for (String text : new String[]{"", "tomorrow", "31-02-2027", "01/15/2027",
                "2027-13-01", "5-Foo-27"}) {
            assertNull(text, ImportValues.date(text));
        }
    }

    @Test
    public void timesAreUnderstoodWithAndWithoutAmAndPm() {
        assertEquals("16:30", ImportValues.time("16:30"));
        assertEquals("09:00", ImportValues.time("9:00"));
        assertEquals("16:30", ImportValues.time("4:30 PM"));
        assertEquals("00:15", ImportValues.time("12:15 am"));
        assertEquals("12:15", ImportValues.time("12:15pm"));
        assertEquals("16:30", ImportValues.time("16:30:00"));
        assertEquals("", ImportValues.time(""));
        assertNull(ImportValues.time("25:00"));
        assertNull(ImportValues.time("16:30 pm"));
        assertNull(ImportValues.time("evening"));
    }

    @Test
    public void theDateOfAFixtureMayBeToBeDeclared() {
        for (String text : new String[]{"", " ", "TBD", "tbd", "T.B.D.", "To be declared"}) {
            assertEquals(text, "TBD", ImportValues.matchDate(text));
        }
        assertEquals("2027-01-31", ImportValues.matchDate("31-01-2027"));
        assertNull(ImportValues.matchDate("31-02-2027"));
        assertNull(ImportValues.matchDate("soon"));
        assertTrue("Undated fixtures are listed last", "TBD".compareTo("2099-12-31") > 0);
    }

    @Test
    public void yearsLabelsAndNamesAreComparedTheWayPeopleWriteThem() {
        for (String text : new String[]{"3", "Year 3", "3rd", "3rd Year", "year3"}) {
            assertEquals(text, 3, ImportValues.year(text));
        }
        for (String text : new String[]{"", "0", "5", "13", "third-ish"}) {
            assertEquals(text, 0, ImportValues.year(text));
        }
        assertArrayEquals(new String[]{"3", ""}, ImportValues.yearAndLabel("Year 3"));
        assertArrayEquals(new String[]{"3", "team b"},
                ImportValues.yearAndLabel("Year 3 (Team B)"));
        assertArrayEquals(new String[]{"3", "team b"},
                ImportValues.yearAndLabel("year 3 - Team B"));
        assertNull(ImportValues.yearAndLabel("Team B"));
        assertNull(ImportValues.yearAndLabel("Year 30"));
        assertEquals(ImportValues.key("Men's 7-a-side"),
                ImportValues.key(" men\u2019s  7\u2013a-side "));
        assertTrue(ImportValues.isDamagedNumber("9.87654E+09"));
        assertFalse(ImportValues.isDamagedNumber("9876543210"));
    }
}
