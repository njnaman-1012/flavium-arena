package in.flavium.arena.imports;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import in.flavium.arena.data.ValidationException;

/**
 * Reads the text of a CSV file into rows of cells, the way Excel and Google Sheets write
 * it: cells in quotes may contain commas, doubled quotes and line breaks.
 * Pure Java, covered by unit tests. The opposite direction is export/Csv.
 */
public final class CsvReader {

    /** Larger files are refused, so a wrongly chosen file cannot freeze the app. */
    public static final int MAX_BYTES = 2 * 1024 * 1024;

    private CsvReader() {
    }

    /**
     * The bytes of a file as CSV text. An Excel workbook is converted. Excel saves "CSV UTF-8" with a marker at the start,
     * and plain "CSV" in the Windows character set, so both are understood.
     */
    public static String decode(byte[] file) {
        if (file.length > MAX_BYTES) {
            throw new ValidationException("This file is larger than 2 MB. Split it into "
                    + "smaller files.");
        }
        if (ExcelReader.isZip(file)) {
            return ExcelReader.toCsv(file);
        }
        if (ExcelReader.isOldExcel(file)) {
            throw new ValidationException("This is an old Excel file (.xls), or one with a "
                    + "password. In Excel choose Save As and the type \"Excel Workbook "
                    + "(.xlsx)\".");
        }
        if (file.length >= 2 && ((file[0] == (byte) 0xFF && file[1] == (byte) 0xFE)
                || (file[0] == (byte) 0xFE && file[1] == (byte) 0xFF))) {
            return withoutMarker(new String(file, StandardCharsets.UTF_16));
        }
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(file)).toString();
        } catch (CharacterCodingException e) {
            text = new String(file, Charset.forName("windows-1252"));
        }
        if (text.indexOf('\0') >= 0) {
            throw new ValidationException("This is not an Excel or CSV file.");
        }
        return withoutMarker(text);
    }

    private static String withoutMarker(String text) {
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    /**
     * Every row of the file, blank ones included, so that row 1 here is row 1 in Excel.
     * Cells are trimmed.
     */
    public static List<List<String>> parse(String csv) {
        String text = withoutMarker(csv);
        char separator = separatorOf(text);
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        int quotedSince = 0;

        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (quoted) {
                if (ch != '"') {
                    cell.append(ch);
                } else if (i + 1 < text.length() && text.charAt(i + 1) == '"') {
                    cell.append('"');
                    i++;
                } else {
                    quoted = false;
                }
            } else if (ch == '"' && cell.toString().trim().isEmpty()) {
                // A quote opens a quoted cell only at its start; elsewhere it is a letter.
                cell.setLength(0);
                quoted = true;
                quotedSince = rows.size() + 1;
            } else if (ch == separator) {
                row.add(clean(cell));
            } else if (ch == '\n' || ch == '\r') {
                if (ch == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') {
                    i++;
                }
                row.add(clean(cell));
                rows.add(row);
                row = new ArrayList<>();
            } else {
                cell.append(ch);
            }
        }
        if (quoted) {
            throw new ValidationException("Row " + quotedSince + " has an opening quote (\") "
                    + "without a closing one, so the file cannot be read.");
        }
        if (cell.length() > 0 || !row.isEmpty()) {
            row.add(clean(cell));
            rows.add(row);
        }
        return rows;
    }

    /** Takes the finished cell and empties the builder for the next one. */
    private static String clean(StringBuilder cell) {
        // Excel sometimes uses a non-breaking space, which trim() does not remove.
        String value = cell.toString().replace('\u00A0', ' ').trim();
        cell.setLength(0);
        // The app's own downloads put an apostrophe before a text that a spreadsheet
        // would run as a formula, such as '+91 98... It is not part of the value.
        if (value.length() > 1 && value.charAt(0) == '\''
                && "=+-@".indexOf(value.charAt(1)) >= 0) {
            value = value.substring(1);
        }
        return value;
    }

    /**
     * Excel uses a semicolon instead of a comma in some countries. The heading row has
     * the most of whichever one separates the cells. Quoted text does not count.
     */
    private static char separatorOf(String text) {
        int commas = 0;
        int semicolons = 0;
        int tabs = 0;
        boolean quoted = false;
        boolean started = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch == '"') {
                quoted = !quoted;
            } else if (!quoted && (ch == '\n' || ch == '\r') && started) {
                break;
            } else if (!quoted && ch == ',') {
                commas++;
            } else if (!quoted && ch == ';') {
                semicolons++;
            } else if (!quoted && ch == '\t') {
                tabs++;
            }
            started = started || Character.isLetterOrDigit(ch);
        }
        if (semicolons > commas && semicolons > tabs) {
            return ';';
        }
        return tabs > commas ? '\t' : ',';
    }
}
