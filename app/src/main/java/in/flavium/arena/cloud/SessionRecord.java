package in.flavium.arena.cloud;

import android.os.Build;

import com.google.android.gms.tasks.Task;
import com.google.firebase.firestore.DocumentReference;
import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FirebaseFirestore;

import java.util.HashMap;
import java.util.Map;

/**
 * The server's record of the device an account is signed in on. The security rules accept
 * a change only from that device, so the record must never be removed by another one.
 */
public final class SessionRecord {

    private SessionRecord() {
    }

    /**
     * Signing out: removes the record only while it names this device. After a takeover it
     * names the new device, which must be able to go on saving. True when it was removed.
     */
    public static Task<Boolean> release(FirebaseFirestore firestore, DocumentReference record,
                                        long device) {
        return firestore.runTransaction(transaction -> {
            if (!names(transaction.get(record), device)) {
                return false;
            }
            transaction.delete(record);
            return true;
        });
    }

    /**
     * Still signed in here: puts the record back when it is missing (version 1.0 of the app
     * removes it when the old device logs out after a takeover). A record that names
     * another device is left alone. True when the record names this device afterwards.
     */
    public static Task<Boolean> keep(FirebaseFirestore firestore, DocumentReference record,
                                     long device) {
        return firestore.runTransaction(transaction -> {
            DocumentSnapshot current = transaction.get(record);
            if (current.exists()) {
                return names(current, device);
            }
            Map<String, Object> mine = new HashMap<>();
            mine.put("dev", device);
            mine.put("name", Build.MODEL);
            transaction.set(record, mine);
            return true;
        });
    }

    static boolean names(DocumentSnapshot record, long device) {
        Long holder = record.exists() ? record.getLong("dev") : null;
        return holder != null && holder == device;
    }
}
