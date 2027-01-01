package in.flavium.arena.ui.sports;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import in.flavium.arena.R;
import in.flavium.arena.ui.common.BaseActivity;
import in.flavium.arena.auth.AccessControl;
import in.flavium.arena.data.CategoryRules;
import in.flavium.arena.imports.NameMatcher;
import in.flavium.arena.model.Category;
import in.flavium.arena.model.RuleField;
import in.flavium.arena.model.RuleSet;
import in.flavium.arena.model.Sport;
import in.flavium.arena.model.SportTemplate;

import java.util.Map;

/**
 * Adds or edits a category. The questions on this screen are not fixed: they come from
 * the template of the category's sport, so Volleyball asks about sets, Swimming about
 * distance and lanes, Cricket about overs. The answers are saved with the category.
 */
public class CategoryEditActivity extends BaseActivity {

    private static final String EXTRA_NAME = "name";
    private static final String EXTRA_FEWEST = "fewest";
    private static final String EXTRA_MOST = "most";

    private EditText etName, etDeadline;
    private Spinner spPreset;
    private LinearLayout rulesContainer;

    private Category category;
    private SportTemplate template;
    private RuleForm form;
    /** Name filled in from a preset, so a later preset may replace it but not a typed name. */
    private String presetName = "";

    /**
     * A new category that an imported file mentions. The form is filled in with the name
     * and, when the file lists team members, with the size of the teams; the person checks
     * it and saves it. The result contains the id of the category as EXTRA_CATEGORY_ID.
     */
    public static Intent add(Context context, String sportId, String name, int fewest,
                             int most) {
        return new Intent(context, CategoryEditActivity.class)
                .putExtra(EXTRA_SPORT_ID, sportId).putExtra(EXTRA_NAME, name)
                .putExtra(EXTRA_FEWEST, fewest).putExtra(EXTRA_MOST, most);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String categoryId = getIntent().getStringExtra(EXTRA_CATEGORY_ID);
        setupScreen(R.layout.activity_category_edit,
                categoryId == null ? "Add category" : "Edit category", true);

        etName = findViewById(R.id.etCategoryName);
        etDeadline = findViewById(R.id.etDeadline);
        spPreset = findViewById(R.id.spPreset);
        rulesContainer = findViewById(R.id.rulesContainer);
        attachDatePicker(etDeadline);

        if (categoryId == null) {
            category = new Category();
            category.sportId = getIntent().getStringExtra(EXTRA_SPORT_ID);
            category.deadline = "";
            category.rules = "";
        } else {
            category = repo.getCategory(categoryId);
            watchRecord("categories", categoryId);
        }
        Sport sport = category == null ? null : repo.getSport(category.sportId);
        if (sport == null) {
            finish();
            return;
        }
        template = repo.getTemplate(sport.templateKey);
        if (template == null) {
            template = repo.getTemplate(SportTemplate.CUSTOM);
        }

        TextView tvIntro = findViewById(R.id.tvCategoryIntro);
        tvIntro.setText(sport.name + ". " + template.source);

        RuleSet values;
        if (category.id == null) {
            values = startingValues(null);
            setUpPresets();
            String name = getIntent().getStringExtra(EXTRA_NAME);
            if (name != null) {
                etName.setText(name);
                SportTemplate.Preset like = NameMatcher.sport(name, template.presets,
                        p -> p.name).match;
                if (like != null) {
                    spPreset.setSelection(template.presets.indexOf(like) + 1);
                }
            }
        } else {
            show(findViewById(R.id.tvPresetLabel), false);
            show(spPreset, false);
            etName.setText(category.name);
            etDeadline.setText(category.deadline);
            values = existingValues();
        }
        form = new RuleForm(this, rulesContainer, template.fields, values);

        findViewById(R.id.btnSaveCategory).setOnClickListener(v -> saveCarefully(this::save));
    }

    /**
     * Values of a saved category. Its own rules are laid over the template's defaults,
     * so a question added to the template later still has an answer. A category from
     * before templates existed gets its rules from its old columns.
     */
    private RuleSet existingValues() {
        RuleSet stored = category.ruleSet();
        if (stored.isEmpty()) {
            return CategoryRules.fromColumns(template, category);
        }
        RuleSet values = template.defaults();
        for (Map.Entry<String, String> entry : stored.asMap().entrySet()) {
            values.put(entry.getKey(), entry.getValue());
        }
        return values;
    }

    /** The answers a new category starts with: those of a preset, and what a file says. */
    private RuleSet startingValues(SportTemplate.Preset preset) {
        RuleSet values = template.valuesFor(preset);
        int most = getIntent().getIntExtra(EXTRA_MOST, 0);
        RuleField type = template.field(RuleSet.PARTICIPATION);
        if (most == 0 || type == null) {
            return values;
        }
        for (String option : type.options) {
            if (!option.equals("Individual") && !option.equals("Singles")) {
                values.put(RuleSet.PARTICIPATION, option);
                values.put(RuleSet.TEAM_MIN,
                        String.valueOf(getIntent().getIntExtra(EXTRA_FEWEST, most)));
                values.put(RuleSet.TEAM_MAX, String.valueOf(most));
                break;
            }
        }
        return values;
    }

    /** The "Start from" list: the ready-made categories of this sport. */
    private void setUpPresets() {
        if (template.presets.isEmpty()) {
            show(findViewById(R.id.tvPresetLabel), false);
            show(spPreset, false);
            return;
        }
        String[] names = new String[template.presets.size() + 1];
        names[0] = "My own category";
        for (int i = 0; i < template.presets.size(); i++) {
            names[i + 1] = template.presets.get(i).name;
        }
        setSpinnerItems(spPreset, names);
        onSpinnerChanged(spPreset, () -> {
            int index = spPreset.getSelectedItemPosition();
            SportTemplate.Preset preset = index <= 0 ? null : template.presets.get(index - 1);
            // Rebuild the form with the preset's values.
            form = new RuleForm(this, rulesContainer, template.fields,
                    startingValues(preset));
            // Suggest the preset's name unless the organiser has typed their own.
            if (textOf(etName).isEmpty() || textOf(etName).equals(presetName)) {
                presetName = preset == null ? "" : preset.name;
                etName.setText(presetName);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshScreen();
    }

    /** Shows the current data. Runs when the screen opens and when shared data changes. */
    @Override
    protected void refreshScreen() {
        if (!AccessControl.canManageCategories(userIn(category == null ? null : category.sportId))) {
            toast("Only Faculty, Cores and the Coach of this sport can change categories.");
            finish();
        }
    }

    private void save() {
        category.name = textOf(etName);
        category.deadline = textOf(etDeadline);
        category.rules = form.read().toText();

        String[] id = new String[1];
        if (attempt(() -> id[0] = repo.saveCategory(currentUser, category))) {
            setResult(RESULT_OK, new Intent().putExtra(EXTRA_CATEGORY_ID, id[0]));
            toast("Category saved");
            finish();
        }
    }
}
