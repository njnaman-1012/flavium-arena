package in.flavium.arena.ui.imports;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.widget.Button;
import android.widget.ListView;
import android.widget.RadioButton;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

import in.flavium.arena.R;
import in.flavium.arena.auth.AccessControl;
import in.flavium.arena.cloud.Cloud;
import in.flavium.arena.data.ValidationException;
import in.flavium.arena.imports.CsvReader;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.ui.common.BaseActivity;
import in.flavium.arena.ui.common.RowAdapter;

/**
 * Registrations or fixtures from an Excel or CSV file, for Faculty and Core. The file is checked
 * completely first and every row is shown with what will happen to it; only a file
 * without errors can be imported. The checking and saving is done by the repository.
 */
public class ImportActivity extends BaseActivity {

    private static final String EXTRA_FIXTURES = "fixtures";

    private boolean fixtures;
    /** The chosen file as CSV text, or null before one was chosen. */
    private String csv;
    private RowAdapter adapter;

    // OpenDocument with any type: phones disagree about the type of such files.
    private final ActivityResultLauncher<String[]> chooseFile = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(), this::onFileChosen);

    public static Intent open(Context context, boolean fixtures) {
        return new Intent(context, ImportActivity.class).putExtra(EXTRA_FIXTURES, fixtures);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (databaseFailed) {
            return;
        }
        fixtures = getIntent().getBooleanExtra(EXTRA_FIXTURES, false);
        setupScreen(R.layout.activity_import,
                fixtures ? "Import fixtures" : "Import registrations", true);
        if (closeIfNotAllowed()) {
            return;
        }
        setText(R.id.tvImportHelp, fixtures ? fixtureHelp() : registrationHelp());

        adapter = new RowAdapter(this);
        ((ListView) findViewById(R.id.listView)).setAdapter(adapter);
        findViewById(R.id.btnTemplate).setOnClickListener(v -> download(exports ->
                fixtures ? exports.fixtureTemplate() : exports.registrationTemplate()));
        findViewById(R.id.btnChooseFile).setOnClickListener(v -> {
            try {
                chooseFile.launch(new String[]{"*/*"});
            } catch (ActivityNotFoundException e) {
                showMessage("This device has no app for choosing a file.");
            }
        });
        findViewById(R.id.btnImport).setOnClickListener(v -> save());
    }

    /** Someone who was logged out while the screen is open must not stay on it. */
    @Override
    protected void refreshScreen() {
        closeIfNotAllowed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshScreen();
    }

    private boolean closeIfNotAllowed() {
        if (AccessControl.canImportCsv(currentUser)) {
            return false;
        }
        toast("Only Faculty and Core can import a file.");
        finish();
        return true;
    }

    private static String registrationHelp() {
        return "1. Download the template and open it in Excel or Google Sheets.\n"
                + "2. Fill in one row for each team or participant.\n"
                + "3. Save it and choose it here (.xlsx or .csv). You see a preview before "
                + "anything is saved.\n\n"
                + "Sport, Category and Branch code must already exist in the app.\n"
                + "Academic year: leave it empty when the branch name has the year in it, "
                + "such as Computer Science 2nd Year. Otherwise 1, 2, 3 or 4.\n"
                + "Team label: only to tell apart two teams of one branch and year, for "
                + "example Team B.\n"
                + "Team or participant: the participant's name. Teams are named after their "
                + "branch and year, so leave it empty for a team.\n"
                + "Members: the players of a team, separated by ;";
    }

    private static String fixtureHelp() {
        return "1. Download the template and open it in Excel or Google Sheets.\n"
                + "2. Fill in one row for each fixture.\n"
                + "3. Save it and choose it here (.xlsx or .csv). You see a preview before "
                + "anything is saved.\n\n"
                + "Both sides must be approved registrations of the category.\n"
                + "Date: 2027-01-31 or 31-01-2027, the day before the month. Write TBD "
                + "or leave it empty if it is not decided yet, and set it in the app later.\n"
                + "Time: 16:30. It may be left empty.\n"
                + "Team label: the team's label, if it has one. When a branch has teams of "
                + "several years, write the year too: Year 3, or Year 3 Team B. In an "
                + "individual category write the participant's name.\n"
                + "Asoo Core email: who scores the match. It may be left empty.\n\n"
                + "Athletics and Swimming have heats and finals instead of fixtures. Set "
                + "those up in the app.";
    }

    // ----- Choosing and checking -----

    private void onFileChosen(Uri file) {
        if (file == null) {
            return; // the chooser was closed without picking anything
        }
        String[] text = new String[1];
        runBusy("Checking the file...", () -> {
            text[0] = CsvReader.decode(read(file));
            return run(text[0], false, false);
        }, report -> {
            csv = text[0];
            showReport(report);
        });
    }

    private ImportReport run(String text, boolean approve, boolean save) {
        return fixtures ? repo.importFixtures(currentUser, text, save)
                : repo.importRegistrations(currentUser, text, approve, save);
    }

    private byte[] read(Uri file) {
        try (InputStream in = getContentResolver().openInputStream(file)) {
            if (in == null) {
                throw new IOException("the file cannot be opened");
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            // One byte over the limit is enough to know that the file is too large.
            while (bytes.size() <= CsvReader.MAX_BYTES && (count = in.read(buffer)) > 0) {
                bytes.write(buffer, 0, count);
            }
            return bytes.toByteArray();
        } catch (IOException | SecurityException e) {
            throw new ValidationException("The file could not be read: " + e.getMessage());
        }
    }

    // ----- Saving -----

    private void save() {
        boolean approve = ((RadioButton) findViewById(R.id.rbApprove)).isChecked();
        String text = csv;
        runBusy("Importing...", () -> run(text, approve, true), report -> {
            if (report.saved) {
                Cloud.get(this).requestSync();
                csv = null;
            } else {
                // The festival changed after the preview, for example through another device.
                showMessage("Nothing was imported. The festival changed after the preview, and "
                        + "some rows no longer fit. They are shown now.");
            }
            showReport(report);
        });
    }

    // ----- The preview, and the result -----

    private void showReport(ImportReport report) {
        int added = report.count(ImportReport.State.NEW);
        int skipped = report.count(ImportReport.State.DUPLICATE);
        int wrong = report.count(ImportReport.State.ERROR);

        show(findViewById(R.id.panelHelp), false);
        show(findViewById(R.id.panelPreview), true);
        ((Button) findViewById(R.id.btnChooseFile)).setText("Choose another file");

        List<String> summary = new ArrayList<>();
        if (report.saved) {
            setText(R.id.tvImportHeadline, report.amount(added) + " imported");
        } else if (wrong > 0) {
            setText(R.id.tvImportHeadline, wrong + (wrong == 1 ? " row has" : " rows have")
                    + " errors");
            summary.add("Nothing is saved. Correct the file and choose it again.");
            summary.add(report.amount(added) + " without errors.");
        } else {
            setText(R.id.tvImportHeadline, added == 0 ? "Nothing new in this file"
                    : report.amount(added) + " ready to import");
            if (added > 0) {
                summary.add("Nothing is saved until you tap Import.");
            }
        }
        if (skipped > 0) {
            summary.add(skipped + (skipped == 1 ? " duplicate " : " duplicates ")
                    + (report.saved ? "skipped." : "will be skipped."));
        }
        summary.addAll(report.notes);
        setText(R.id.tvImportSummary, TextUtils.join("\n", summary));
        show(findViewById(R.id.tvImportSummary), !summary.isEmpty());

        // Errors first, then duplicates, so nobody has to search for them.
        List<RowAdapter.Row> rows = new ArrayList<>();
        addRows(rows, report, ImportReport.State.ERROR, "Error");
        addRows(rows, report, ImportReport.State.DUPLICATE, "Skipped");
        addRows(rows, report, ImportReport.State.NEW, report.saved ? "Added" : "New");
        adapter.setRows(rows);

        boolean canImport = !report.saved && wrong == 0 && added > 0;
        show(findViewById(R.id.rgStatus), canImport && !fixtures);
        Button btnImport = findViewById(R.id.btnImport);
        show(btnImport, canImport);
        btnImport.setText("Import " + report.amount(added));
    }

    private static void addRows(List<RowAdapter.Row> rows, ImportReport report,
                                ImportReport.State state, String badge) {
        for (ImportReport.Row r : report.rows) {
            if (r.state != state) {
                continue;
            }
            String place = "Row " + r.number + (r.detail.isEmpty() ? "" : ": " + r.detail);
            rows.add(new RowAdapter.Row(String.valueOf(r.number), r.title,
                    place + (r.messages.isEmpty() ? ""
                            : "\n" + TextUtils.join("\n", r.messages)), badge));
            rows.get(rows.size() - 1).circleText = String.valueOf(r.number);
        }
    }
}
