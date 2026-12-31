package in.flavium.arena.ui.main;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.widget.TextView;

import in.flavium.arena.R;
import in.flavium.arena.ui.common.BaseActivity;

/**
 * About: the installed version, what the app is for and how to reach its developer.
 * Open to everyone, no login needed. The developer's details are in strings.xml.
 */
public class AboutActivity extends BaseActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupScreen(R.layout.activity_about, "About", true);
        ((TextView) findViewById(R.id.tvAboutVersion)).setText("Version " + versionName());

        String email = getString(R.string.developer_email);
        findViewById(R.id.rowDeveloperEmail).setOnClickListener(v -> open(
                new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + email))
                        .putExtra(Intent.EXTRA_SUBJECT, getString(R.string.app_name)), email));
        String link = getString(R.string.developer_link);
        findViewById(R.id.rowDeveloperLink).setOnClickListener(v -> open(
                new Intent(Intent.ACTION_VIEW, Uri.parse(link)), link));
    }

    /** Opens the email or browser app, or shows the address when the phone has none. */
    private void open(Intent intent, String address) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            showMessage("No app on this phone can open this:\n" + address);
        }
    }

    /** The installed version, as Google Play shows it. */
    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }
}
