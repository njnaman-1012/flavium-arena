package in.flavium.arena;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import in.flavium.arena.data.ValidationException;
import in.flavium.arena.export.ExcelWriter;
import in.flavium.arena.imports.CsvReader;

/** Excel workbooks: written by the app, and the way Excel itself stores cells. */
public class ExcelImportTest {

    private static byte[] zip(String... namesAndTexts) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (int i = 0; i < namesAndTexts.length; i += 2) {
                zip.putNextEntry(new ZipEntry(namesAndTexts[i]));
                zip.write(namesAndTexts[i + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    /** A workbook whose first tab is stored as sheet2, with shared texts and styles. */
    private static byte[] workbook(String rows) throws IOException {
        return zip("xl/workbook.xml", "<workbook xmlns:r=\"r\"><workbookPr/><sheets>"
                        + "<sheet name=\"List\" sheetId=\"2\" r:id=\"rId7\"/>"
                        + "<sheet name=\"Old\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
                "xl/_rels/workbook.xml.rels", "<Relationships>"
                        + "<Relationship Id=\"rId1\" Target=\"worksheets/sheet1.xml\"/>"
                        + "<Relationship Id=\"rId7\" Target=\"/xl/worksheets/sheet2.xml\"/>"
                        + "</Relationships>",
                "xl/sharedStrings.xml", "<sst><si><t>Sport</t></si>"
                        + "<si><r><t>Tug </t></r><r><t>of War</t></r></si></sst>",
                "xl/styles.xml", "<styleSheet><numFmts><numFmt numFmtId=\"170\" "
                        + "formatCode=\"[Red]0&quot; days&quot;\"/></numFmts><cellStyleXfs>"
                        + "<xf numFmtId=\"14\"/></cellStyleXfs><cellXfs><xf numFmtId=\"0\"/>"
                        + "<xf numFmtId=\"14\"/><xf numFmtId=\"20\"/><xf numFmtId=\"170\"/>"
                        + "</cellXfs></styleSheet>",
                "xl/worksheets/sheet1.xml", "<worksheet><sheetData/></worksheet>",
                "xl/worksheets/sheet2.xml", "<worksheet><sheetData>" + rows
                        + "</sheetData></worksheet>");
    }

    private static void refused(String part, byte[] file) {
        try {
            CsvReader.decode(file);
            fail("Accepted");
        } catch (ValidationException expected) {
            assertTrue(expected.getMessage(), expected.getMessage().contains(part));
        }
    }

    @Test
    public void whatTheAppWritesIsReadBackUnchanged() {
        List<List<String>> rows = Arrays.asList(Arrays.asList("Sport", "Name", "Phone"),
                Arrays.asList("Tug of War", "Zoë \"Z\" <Rao> & Co, B", "09816008923"),
                Arrays.asList("", "=1+1", "20-01-2027"));
        assertEquals(rows, CsvReader.parse(CsvReader.decode(ExcelWriter.write("A & B", rows))));
    }

    @Test
    public void cellsAreReadTheWayExcelStoresThem() throws IOException {
        List<List<String>> rows = CsvReader.parse(CsvReader.decode(workbook(
                "<row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"C1\" t=\"s\"><v>1</v></c></row>"
                        + "<row r=\"3\"><c r=\"A3\"><v>9.816008923E9</v></c>"
                        + "<c r=\"B3\" s=\"1\"><v>46407</v></c>"
                        + "<c r=\"C3\" s=\"2\"><v>0.6875</v></c>"
                        + "<c r=\"D3\" s=\"3\"><v>2</v></c>"
                        + "<c r=\"E3\" t=\"str\"><f>A1</f><v>CS 2ND</v></c><c r=\"F3\" s=\"1\"/>"
                        + "</row>")));
        // The first rows are as wide as the sheet: a note beside the table is a column
        // without a heading, not a misplaced comma.
        assertEquals(Arrays.asList("Sport", "", "Tug of War", "", ""), rows.get(0));
        assertEquals("A blank row keeps its number", 3, rows.size());
        assertEquals(Arrays.asList("9816008923", "2027-01-20", "16:30", "2", "CS 2ND"),
                rows.get(2));
    }

    @Test
    public void otherAndUnsafeFilesAreRefusedWithAReason() throws IOException {
        refused("Extract", zip("1 Registrations/Chess.csv", "Sport"));
        refused("damaged", zip("xl/workbook.xml", "<workbook>"));
        refused("damaged", zip("xl/workbook.xml",
                "<!DOCTYPE a [<!ENTITY x \"y\">]><workbook>&x;</workbook>"));
        refused("row 1048576", workbook("<row r=\"1048576\"><c r=\"A1048576\"><v>1</v></c></row>"));
    }
}
