import {
  runTransaction, type DocumentData, type DocumentReference, type Firestore,
} from 'firebase/firestore';
import { answer } from './firestoreRemoteStore';

/**
 * The server's record of the device an account is signed in on, as in
 * cloud/SessionRecord.java. The rules accept a change only from that device, so another device
 * must never remove the record.
 *
 * The name carries the version of the app. Faculty can see with it that nobody is on an old
 * version any more (docs/WEB_APP_PLAN.md, section 6).
 */

/**
 * Signing in: this device becomes the one of the account. False, and nothing changes, when
 * another device is and the person has not decided to sign that one out.
 */
export function takeSession(db: Firestore, record: DocumentReference, device: number, name: string,
  evenIfElsewhere: boolean): Promise<boolean> {
  return answer(runTransaction(db, async (transaction) => {
    const current = await transaction.get(record);
    if (current.exists() && !names(current.data(), device) && !evenIfElsewhere) {
      return false;
    }
    transaction.set(record, { dev: device, name });
    return true;
  }));
}

/** Signing out: removes the record only while it names this device. True when removed. */
export function releaseSession(db: Firestore, record: DocumentReference,
  device: number): Promise<boolean> {
  return answer(runTransaction(db, async (transaction) => {
    if (!names((await transaction.get(record)).data(), device)) {
      return false;
    }
    transaction.delete(record);
    return true;
  }));
}

/** Still signed in: puts a missing record back. True when it names this device afterwards. */
export function keepSession(db: Firestore, record: DocumentReference, device: number,
  name: string): Promise<boolean> {
  return answer(runTransaction(db, async (transaction) => {
    const current = await transaction.get(record);
    if (current.exists()) {
      return names(current.data(), device);
    }
    transaction.set(record, { dev: device, name });
    return true;
  }));
}

export function names(record: DocumentData | undefined, device: number): boolean {
  return record?.dev === device;
}
