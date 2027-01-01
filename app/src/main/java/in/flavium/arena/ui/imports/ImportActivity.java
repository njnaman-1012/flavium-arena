package in.flavium.arena.ui.imports;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.ListView;
import android.widget.RadioButton;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import in.flavium.arena.R;
import in.flavium.arena.auth.AccessControl;
import in.flavium.arena.cloud.Cloud;
import in.flavium.arena.data.ValidationException;
import in.flavium.arena.export.ExportFile;
import in.flavium.arena.imports.CsvReader;
import in.flavium.arena.imports.ImportOptions;
import in.flavium.arena.imports.ImportReport;
import in.flavium.arena.ui.common.BaseActivity;
import in.flavium.arena.ui.common.RowAdapter;
import in.flavium.arena.ui.sports.CategoryEditActivity;

/**
 * Registrations or fixtures from an Excel or CSV file, for Faculty and Core. The file is
 * checked first and every row is shown with what will happen to it. Good rows can be
 * imported while the others are skipped and saved as a file to correct. A name that is not
 * in the app is asked once and the answer counts for all its rows. The checking and saving
 * is done by the repository.
 */
public class ImportActivity extends BaseActivity {

    private static final String EXTRA_FIXTURES = "fixtures";

    private boolean fixtures;
    /** The chosen file as CSV text, or null before one was chosen. */
    private String csv;
    /** The answers so far: what names stand for, and whether late entries are accepted. */
    private ImportOptions options = new ImportOptions();
    private ImportReport shown;
    private RowAdapter adapter;
    private CheckBox cbLate;
    /** The name for which a category is being added on the category screen. */
    private String addingFor;

    // OpenDocument with any type: phones disagree about the type of such files.
    private final ActivityResultLauncher<String[]> chooseFile = registerForActivityResult(
            new ActivityResultContracts.OpenDocument(), this::onFileChosen);
    private final ActivityResultLauncher<Intent> addCategory = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), result -> {
                String key = addingFor;
                addingFor = null;
                String id = result.getData() == null ? null
                        : result.getData().getStringExtra(EXTRA_CATEGORY_ID);
                if (key != null && id != null) {
                    options.choices.put(key, id);
                    checkAgain();
                }
            });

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
        cbLate = findViewById(R.id.cbLate);
        // A click, not a change: setting the tick from the program must not check again.
        cbLate.setOnClickListener(v -> {
            options.evenIfLate = cbLate.isChecked();
            checkAgain();
        });
        findViewById(R.id.btnSkipped).setOnClickListener(v -> {
            String rows = shown.skippedRows();
            download(exports -> new ExportFile(
                    fixtures ? "Skipped_fixtures.csv" : "Skipped_registrations.csv",
                    ExportFile.TYPE_CSV, rows.getBytes(StandardCharsets.UTF_8)));
        });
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
                + "anything is saved. Rows with a problem are skipped, and you can save them "
                + "as a file to correct.\n\n"
                + "Your own file works too: the columns may be in any order, and names may be "
                + "written differently, such as Mens or CS 2nd. If a name is not clear, the "
                + "app asks you once.\n"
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
                + "anything is saved. Rows with a problem are skipped, and you can save them "
                + "as a file to correct.\n\n"
                + "Both sides must be approved registrations of the category.\n"
                + "Date: 31-01-2027 or 31 Jan 2027, the day before the month. Write TBD "
                + "or leave it empty if it is not decided yet, and set it in the app later.\n"
                + "Time: 16:30 or 4:30 PM. It may be left empty.\n"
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
            return run(text[0], new ImportOptions());
        }, report -> {
            csv = text[0];
            options = new ImportOptions();
            showReport(report);
        });
    }

    /** The preview with the latest answers. */
    private void checkAgain() {
        if (csv == null) {
            return;
        }
        String text = csv;
        runBusy("Checking the file...", () -> run(text, options), this::showReport);
    }

    private ImportReport run(String text, ImportOptions with) {
        return fixtures ? repo.importFixtures(currentUser, text, with)
                : repo.importRegistrations(currentUser, text, with);
    }

    // ----- Names that are not clear -----

    /** Lets the person say once what a name stands for. */
    private void choose(ImportReport.Name name) {
        List<String> labels = new ArrayList<>();
        for (ImportReport.Option option : name.options) {
            labels.add(option.label);
        }
        boolean canAdd = name.kind == ImportReport.NameKind.CATEGORY;
        if (canAdd) {
            labels.add("+ Add \"" + name.written + "\" as a new category");
        }
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("What is \"" + name.written + "\"?")
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    if (which < name.options.size()) {
                        options.choices.put(name.key, name.options.get(which).id);
                        checkAgain();
                    } else {
                        addCategory(name);
                    }
                })
                .setNegativeButton("Cancel", null);
        if (name.chosen) {
            dialog.setNeutralButton("Undo my choice", (d, which) -> {
                options.choices.remove(name.key);
                checkAgain();
            });
        }
        dialog.show();
    }

    /** A category is only ever added by the person, on the usual screen with its rules. */
    private void addCategory(ImportReport.Name name) {
        showDialog("Add \"" + name.written + "\" to " + name.place + "? You check its settings "
                        + "on the next screen. It is added when you tap Save there.",
                R.drawable.ic_info, false, "Continue", "Cancel", () -> {
                    addingFor = name.key;
                    addCategory.launch(CategoryEditActivity.add(this, name.sportId,
                            name.written, name.fewest, name.most));
                });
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
        ImportOptions with = new ImportOptions();
        with.save = true;
        with.approve = ((RadioButton) findViewById(R.id.rbApprove)).isChecked();
        with.evenIfLate = options.evenIfLate;
        with.choices.putAll(options.choices);
        with.seen = shown.fingerprint();
        String text = csv;
        runBusy("Importing...", () -> run(text, with), report -> {
            if (report.saved) {
                Cloud.get(this).requestSync();
                csv = null;
            } else {
                // The festival changed after the preview, for example through another device.
                showMessage("Nothing was imported yet. The festival changed after the preview, "
                        + "so please look at the new preview and tap Import again.");
            }
            showReport(report);
        });
    }

    // ----- The preview, and the result -----

    private void showReport(ImportReport report) {
        shown = report;
        int added = report.count(ImportReport.State.NEW);
        int duplicates = report.count(ImportReport.State.DUPLICATE);
        int wrong = report.count(ImportReport.State.ERROR);
        int open = report.openNames();

        show(findViewById(R.id.panelHelp), false);
        show(findViewById(R.id.btnTemplate), false);
        show(findViewById(R.id.panelPreview), true);
        ((Button) findViewById(R.id.btnChooseFile)).setText("Choose another file");

        List<String> summary = new ArrayList<>();
        if (report.saved) {
            setText(R.id.tvImportHeadline, report.amount(added) + " imported");
        } else {
            setText(R.id.tvImportHeadline, added == 0 ? "No row can be imported yet"
                    : report.amount(added) + " ready to import");
            if (added == 0 && wrong == 0) {
                setText(R.id.tvImportHeadline, "Nothing new in this file");
            } else if (added > 0) {
                summary.add("Nothing is saved until you tap Import.");
            }
            if (open > 0) {
                summary.add(open + (open == 1 ? " name is" : " names are") + " not clear. Tap "
                        + "Choose below; one answer counts for all its rows.");
            }
        }
        if (wrong > 0) {
            summary.add(wrong + (wrong == 1 ? " row with a problem " : " rows with a problem ")
                    + (report.saved ? "skipped." : "will be skipped."));
        }
        if (duplicates > 0) {
            summary.add(duplicates + (duplicates == 1 ? " duplicate " : " duplicates ")
                    + (report.saved ? "skipped." : "will be skipped."));
        }
        summary.addAll(report.notes);
        setText(R.id.tvImportSummary, TextUtils.join("\n", summary));
        show(findViewById(R.id.tvImportSummary), !summary.isEmpty());

        // What needs an answer first, then errors and duplicates, so nobody has to search.
        List<RowAdapter.Row> rows = new ArrayList<>();
        if (!report.saved) {
            addNames(rows, report, true);
        }
        addRows(rows, report, ImportReport.State.ERROR, "Skipped");
        addRows(rows, report, ImportReport.State.DUPLICATE, "Duplicate");
        addNames(rows, report, false);
        addRows(rows, report, ImportReport.State.NEW, report.saved ? "Added" : "New");
        adapter.setRows(rows);

        int late = report.saved ? 0 : report.lateRows();
        show(cbLate, late > 0);
        cbLate.setChecked(options.evenIfLate);
        cbLate.setText("Import anyway: " + late + (late == 1 ? " row is" : " rows are")
                + " after the registration deadline");

        boolean canImport = !report.saved && added > 0;
        show(findViewById(R.id.rgStatus), canImport && !fixtures);
        Button btnImport = findViewById(R.id.btnImport);
        show(btnImport, canImport);
        btnImport.setText(report.action());
        show(findViewById(R.id.btnSkipped), wrong + duplicates > 0);
    }

    /** The names that were not written as in the app: open ones, or those with a meaning. */
    private void addNames(List<RowAdapter.Row> rows, ImportReport report, boolean open) {
        for (ImportReport.Name name : report.names) {
            if (name.isOpen() != open) {
                continue;
            }
            String what = name.kind == ImportReport.NameKind.SPORT ? "Sport"
                    : name.kind == ImportReport.NameKind.BRANCH ? "Branch"
                    : name.kind == ImportReport.NameKind.CATEGORY ? "Category in " + name.place
                    : "Side in " + name.place;
            String text = what + ", " + name.rows + (name.rows == 1 ? " row" : " rows") + "\n"
                    + (!open ? (name.chosen ? "You chose: " : "Read as: ") + name.meaning
                    : name.possible > 1 ? "This could be more than one. Which one is it?"
                    : name.kind == ImportReport.NameKind.SPORT ? "Not found in the app. Choose "
                    + "the right one, or add the sport first and choose the file again."
                    : "Not found in the app. Which one is it?");
            RowAdapter.Row row = new RowAdapter.Row(name.key, "\"" + name.written + "\"", text, "");
            row.circleText = open ? "?" : "=";
            if (!report.saved) {   // afterwards there is nothing left to decide
                row.actionText = open ? "Choose" : "Change";
                row.onAction = () -> choose(name);
            }
            rows.add(row);
        }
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
