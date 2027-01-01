package in.flavium.arena.imports;

import org.xml.sax.Attributes;
import org.xml.sax.InputSource;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.StringReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import javax.xml.parsers.ParserConfigurationException;
import javax.xml.parsers.SAXParserFactory;

import in.flavium.arena.data.ValidationException;

/**
 * Reads the first sheet of an Excel workbook (.xlsx) and gives it back as CSV text, so
 * that a workbook goes through exactly the same checks as a CSV file. An .xlsx file is a
 * zip of XML files, which Java can read without a library.
 * Pure Java, covered by unit tests. The opposite direction is export/ExcelWriter.
 */
public final class ExcelReader {

    /** Far more than a full import needs; stops a file that unpacks to an endless size. */
    private static final int MAX_UNPACKED = 40 * 1024 * 1024;
    private static final int MAX_ROW = 20000;
    private static final int MAX_COLUMN = 200;

    private final Map<String, byte[]> parts = new HashMap<>();
    private final List<String> sharedTexts = new ArrayList<>();
    /** For every cell style: whether it shows the number as a date or time. */
    private final List<Boolean> dateStyles = new ArrayList<>();
    private boolean from1904;

    private ExcelReader() {
    }

    /** True for anything zipped, which every .xlsx file is. */
    static boolean isZip(byte[] file) {
        return file.length >= 2 && file[0] == 'P' && file[1] == 'K';
    }

    /** True for the workbooks of Excel 97 to 2003 (.xls), which cannot be read. */
    static boolean isOldExcel(byte[] file) {
        return file.length >= 4 && file[0] == (byte) 0xD0 && file[1] == (byte) 0xCF
                && file[2] == 0x11 && file[3] == (byte) 0xE0;
    }

    static String toCsv(byte[] file) {
        try {
            return new ExcelReader().read(file);
        } catch (IOException | SAXException | ParserConfigurationException
                 | IllegalArgumentException e) {
            throw new ValidationException("This Excel file is damaged or protected with a "
                    + "password. Open it in Excel and save it again as .xlsx.");
        }
    }

    private String read(byte[] file) throws IOException, SAXException,
            ParserConfigurationException {
        unpack(file);
        if (!parts.containsKey("xl/workbook.xml")) {
            throw new ValidationException("This is a zip file, not an Excel file. Extract "
                    + "it first (tap it in the Files app), then choose one of the files "
                    + "inside it.");
        }
        String sheet = firstSheet();
        if (!parts.containsKey(sheet)) {
            throw new IOException("no sheet");
        }
        readSharedTexts();
        readStyles();
        return csvOf(readCells(parts.get(sheet)));
    }

    private void unpack(byte[] file) throws IOException {
        int total = 0;
        byte[] buffer = new byte[8192];
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(file))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String name = entry.getName().replace('\\', '/');
                boolean needed = name.startsWith("xl/") && (name.endsWith(".xml")
                        || name.endsWith(".rels"));
                ByteArrayOutputStream part = new ByteArrayOutputStream();
                int count;
                while ((count = zip.read(buffer)) > 0) {
                    total += count;
                    if (total > MAX_UNPACKED) {
                        throw new ValidationException("This Excel file is too large. Copy "
                                + "the rows into the template and choose that file.");
                    }
                    if (needed) {
                        part.write(buffer, 0, count);
                    }
                }
                if (needed) {
                    parts.put(name, part.toByteArray());
                }
            }
        }
    }

    /** The path of the sheet whose tab stands first. */
    private String firstSheet() throws IOException, SAXException, ParserConfigurationException {
        String[] id = new String[1];
        parse(parts.get("xl/workbook.xml"), new DefaultHandler() {
            @Override
            public void startElement(String uri, String name, String q, Attributes a) {
                if (name.equals("sheet") && id[0] == null) {
                    for (int i = 0; i < a.getLength(); i++) {
                        if (a.getLocalName(i).equals("id")) {
                            id[0] = a.getValue(i);
                        }
                    }
                } else if (name.equals("workbookPr")) {
                    String value = a.getValue("date1904");
                    from1904 = "1".equals(value) || "true".equals(value);
                }
            }
        });
        String[] path = {"xl/worksheets/sheet1.xml"};
        byte[] links = parts.get("xl/_rels/workbook.xml.rels");
        if (links != null && id[0] != null) {
            parse(links, new DefaultHandler() {
                @Override
                public void startElement(String uri, String name, String q, Attributes a) {
                    if (name.equals("Relationship") && id[0].equals(a.getValue("Id"))) {
                        String target = a.getValue("Target");
                        path[0] = target.startsWith("/") ? target.substring(1)
                                : "xl/" + target;
                    }
                }
            });
        }
        return path[0];
    }

    private void readSharedTexts() throws IOException, SAXException,
            ParserConfigurationException {
        byte[] part = parts.get("xl/sharedStrings.xml");
        if (part == null) {
            return;
        }
        parse(part, new TextHandler() {
            private final StringBuilder item = new StringBuilder();

            @Override
            void end(String name, String text) {
                if (name.equals("t") && !phonetic) {
                    item.append(text);
                } else if (name.equals("si")) {
                    sharedTexts.add(item.toString());
                    item.setLength(0);
                }
            }
        });
    }

    private void readStyles() throws IOException, SAXException, ParserConfigurationException {
        byte[] part = parts.get("xl/styles.xml");
        if (part == null) {
            return;
        }
        Map<String, String> formats = new HashMap<>();
        parse(part, new DefaultHandler() {
            private boolean inCellFormats;

            @Override
            public void startElement(String uri, String name, String q, Attributes a) {
                if (name.equals("numFmt")) {
                    formats.put(a.getValue("numFmtId"), a.getValue("formatCode"));
                } else if (name.equals("cellXfs")) {
                    inCellFormats = true;
                } else if (name.equals("xf") && inCellFormats) {
                    String id = a.getValue("numFmtId");
                    dateStyles.add(isDate(id == null ? "0" : id, formats.get(id)));
                }
            }

            @Override
            public void endElement(String uri, String name, String q) {
                if (name.equals("cellXfs")) {
                    inCellFormats = false;
                }
            }
        });
    }

    private static boolean isDate(String id, String code) {
        if (code != null) {
            // Quoted words, escaped letters and [Red] say nothing about the kind of number.
            return code.replaceAll("\"[^\"]*\"|\\\\.|\\[[^\\]]*\\]", "")
                    .toLowerCase(Locale.ROOT).matches(".*[ymdhs].*");
        }
        int n = Integer.parseInt(id);
        return n >= 14 && n <= 22 || n >= 27 && n <= 36 || n >= 45 && n <= 47
                || n >= 50 && n <= 58;
    }

    /** Row number, then column number, both from 0. Empty cells are left out. */
    private TreeMap<Integer, TreeMap<Integer, String>> readCells(byte[] sheet)
            throws IOException, SAXException, ParserConfigurationException {
        TreeMap<Integer, TreeMap<Integer, String>> rows = new TreeMap<>();
        parse(sheet, new TextHandler() {
            private int row = -1;
            private int column = -1;
            private String type;
            private String style;
            private String value = "";

            @Override
            void start(String name, Attributes a) {
                if (name.equals("row")) {
                    String number = a.getValue("r");
                    row = number == null ? row + 1 : Integer.parseInt(number) - 1;
                    column = -1;
                } else if (name.equals("c")) {
                    String place = a.getValue("r");
                    column = place == null ? column + 1 : columnOf(place);
                    type = a.getValue("t");
                    style = a.getValue("s");
                    value = "";
                }
            }

            @Override
            void end(String name, String text) {
                if (name.equals("v")) {
                    value = text;
                } else if (name.equals("t") && !phonetic) {
                    value += text;
                } else if (name.equals("c")) {
                    String shown = shown(type, style, value);
                    if (shown.trim().isEmpty() || column >= MAX_COLUMN) {
                        return;
                    }
                    if (row >= MAX_ROW) {
                        throw new ValidationException("This sheet has something in row "
                                + (row + 1) + ". Delete everything below your list and "
                                + "save the file again.");
                    }
                    if (!rows.containsKey(row)) {
                        rows.put(row, new TreeMap<>());
                    }
                    rows.get(row).put(column, shown);
                }
            }
        });
        return rows;
    }

    /** "AB12" is column 27, counted from 0. */
    private static int columnOf(String place) {
        int column = 0;
        for (int i = 0; i < place.length() && Character.isLetter(place.charAt(i)); i++) {
            column = column * 26 + (Character.toUpperCase(place.charAt(i)) - 'A' + 1);
        }
        return column - 1;
    }

    private String shown(String type, String style, String value) {
        if (value.isEmpty()) {
            return "";
        }
        if ("s".equals(type)) {
            int index = Integer.parseInt(value.trim());
            if (index < 0 || index >= sharedTexts.size()) {
                throw new IllegalArgumentException("no such text");
            }
            return sharedTexts.get(index);
        }
        if ("b".equals(type)) {
            return value.equals("1") ? "TRUE" : "FALSE";
        }
        if (type != null && !type.equals("n")) {
            return value;   // text in the cell, the text of a formula, an error or a date
        }
        int index = style == null ? 0 : Integer.parseInt(style);
        if (index >= 0 && index < dateStyles.size() && dateStyles.get(index)) {
            return dateOrTime(Double.parseDouble(value));
        }
        // A phone number may be stored as 9.8160089229999997E9, so it is written out,
        // with the 15 digits that Excel itself keeps.
        BigDecimal number = new BigDecimal(value.trim())
                .round(new java.math.MathContext(15)).stripTrailingZeros();
        return number.signum() == 0 ? "0" : number.toPlainString();
    }

    /** Excel counts days since 30 December 1899; the time is the part after the point. */
    private String dateOrTime(double days) {
        if (days < 0 || days > 2958466) {
            throw new IllegalArgumentException("not a date");
        }
        long minutes = Math.round(days * 24 * 60);
        boolean time = minutes % (24 * 60) != 0;
        boolean date = minutes >= 24 * 60;
        SimpleDateFormat format = new SimpleDateFormat(
                !date ? "HH:mm" : time ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        long epoch = from1904 && date ? -24107L : -25569L;   // days before 1 January 1970
        return format.format(new Date((epoch * 24 * 60 + minutes) * 60000L));
    }

    /** Blank rows are kept, so that a row has the number it has in Excel. */
    private static String csvOf(TreeMap<Integer, TreeMap<Integer, String>> rows) {
        StringBuilder csv = new StringBuilder();
        int next = 0;
        int width = 0;
        for (TreeMap<Integer, String> row : rows.values()) {
            width = Math.max(width, row.lastKey());
        }
        for (Map.Entry<Integer, TreeMap<Integer, String>> row : rows.entrySet()) {
            for (; next < row.getKey(); next++) {
                csv.append('\n');
            }
            // The headings get a cell for every column, so a note beside the table is
            // seen as a column without a heading and not as a misplaced comma.
            int last = next < ImportTable.HEADING_ROWS ? width : row.getValue().lastKey();
            for (int i = 0; i <= last; i++) {
                String cell = row.getValue().get(i);
                csv.append(i == 0 ? "" : ",");
                if (cell != null) {
                    csv.append('"').append(cell.replace("\"", "\"\"")).append('"');
                }
            }
            csv.append('\n');
            next++;
        }
        return csv.toString();
    }

    // ----- XML -----

    /** Collects the text of the innermost element. */
    private abstract static class TextHandler extends DefaultHandler {
        private final StringBuilder text = new StringBuilder();
        /** Inside a pronunciation note, which Excel stores next to some Asian texts. */
        boolean phonetic;

        void start(String name, Attributes a) {
        }

        abstract void end(String name, String text);

        @Override
        public void startElement(String uri, String name, String q, Attributes a) {
            text.setLength(0);
            phonetic = phonetic || name.equals("rPh");
            start(name, a);
        }

        @Override
        public void characters(char[] ch, int start, int length) {
            text.append(ch, start, length);
        }

        @Override
        public void endElement(String uri, String name, String q) {
            end(name, text.toString());
            text.setLength(0);
            if (name.equals("rPh")) {
                phonetic = false;
            }
        }
    }

    private static void parse(byte[] xml, DefaultHandler handler) throws IOException,
            SAXException, ParserConfigurationException {
        // Excel never writes a DOCTYPE. A file with one could make the parser open other
        // files or grow without end.
        if (new String(xml, StandardCharsets.ISO_8859_1).replace("\0", "")
                .contains("<!DOCTYPE")) {
            throw new IOException("unexpected DOCTYPE");
        }
        SAXParserFactory factory = SAXParserFactory.newInstance();
        factory.setNamespaceAware(true);
        org.xml.sax.XMLReader reader = factory.newSAXParser().getXMLReader();
        reader.setContentHandler(handler);
        reader.setErrorHandler(handler);
        reader.setEntityResolver((publicId, systemId) -> new InputSource(new StringReader("")));
        reader.parse(new InputSource(new ByteArrayInputStream(xml)));
    }
}
