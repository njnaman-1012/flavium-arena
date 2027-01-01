import { deleteApp, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, EmailAuthProvider, inMemoryPersistence,
  initializeAuth, onAuthStateChanged, reauthenticateWithCredential, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, updatePassword, type Auth, type User,
} from 'firebase/auth';
import { doc, getDocFromServer, onSnapshot, setDoc, type Firestore } from 'firebase/firestore';
import { Problem } from '../model/access';
import { Refused, Unavailable } from '../sync/remoteStore';
import { answer, ask } from './firestoreRemoteStore';
import { keepSession, names, releaseSession, takeSession } from './sessionRecord';

/** What the festival says about an account, before anything of it is stored here. */
export interface Profile {
  role: string;
  branchId: string | null;
  active: boolean;
}

/** Which device an account is signed in on, as the server says. */
export type Holder = 'this device' | 'another device' | 'none';

/** Who is signed in: Firebase Authentication and the session record. A list in the tests. */
export interface Identity {
  /** The sign-in that Firebase remembers from earlier, or null. */
  ready(): Promise<string | null>;
  /** Firebase ended the sign-in: the login was deleted or disabled, or its password changed. */
  onEnded(ended: () => void): void;
  /** Asks Firebase whether the sign-in is still good. If not, "ended" is called. */
  check(): Promise<void>;
  signIn(email: string, password: string): Promise<string>;
  signOut(): Promise<void>;
  /** The account of the festival that this sign-in is, or null. */
  accountOf(uid: string): Promise<string | null>;
  profile(account: string): Promise<Profile | null>;
  /** Makes this device the one of the account. False: another one is, and was left alone. */
  take(uid: string, evenIfElsewhere: boolean): Promise<boolean>;
  /** Puts a missing record back. False when another device has the account now. */
  keep(uid: string): Promise<boolean>;
  release(uid: string): Promise<void>;
  follow(uid: string, heard: (holder: Holder) => void): () => void;
  createLogin(email: string, password: string, account: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
}

const TIMEOUT = 25_000;

/** The Firebase part of cloud/Cloud.java. A password goes to Firebase and nowhere else. */
export class FirebaseIdentity implements Identity {
  constructor(private readonly auth: Auth, private readonly db: Firestore,
    private readonly device: number, private readonly options: FirebaseOptions,
    private readonly emulator: string) {}

  async ready(): Promise<string | null> {
    await this.auth.authStateReady();
    return this.auth.currentUser?.uid ?? null;
  }

  onEnded(ended: () => void): void {
    onAuthStateChanged(this.auth, (user) => user ?? ended());
  }

  async check(): Promise<void> {
    await this.auth.currentUser?.reload().catch(() => {});
  }

  async signIn(email: string, password: string): Promise<string> {
    return (await asked(signInWithEmailAndPassword(this.auth, email.trim(), password))).user.uid;
  }

  signOut(): Promise<void> {
    return signOut(this.auth);
  }

  async accountOf(uid: string): Promise<string | null> {
    const link = (await ask(() => getDocFromServer(this.link(uid)))).data();
    return typeof link?.userId === 'string' ? link.userId : null;
  }

  async profile(account: string): Promise<Profile | null> {
    const row = (await ask(() => getDocFromServer(doc(this.db, `festivals/main/pub/users:${account}`)))).data();
    const values = row?.v as Record<string, unknown> | undefined;
    return row && row.del !== true && values ? {
      role: String(values.role), active: values.active === 1,
      branchId: typeof values.branch_id === 'string' ? values.branch_id : null,
    } : null;
  }

  take(uid: string, evenIfElsewhere: boolean): Promise<boolean> {
    return takeSession(this.db, this.session(uid), this.device, deviceName(), evenIfElsewhere);
  }

  keep(uid: string): Promise<boolean> {
    return keepSession(this.db, this.session(uid), this.device, deviceName());
  }

  async release(uid: string): Promise<void> {
    await releaseSession(this.db, this.session(uid), this.device);
  }

  follow(uid: string, heard: (holder: Holder) => void): () => void {
    return onSnapshot(this.session(uid), { includeMetadataChanges: true }, (snapshot) => {
      if (!snapshot.metadata.fromCache) {
        heard(!snapshot.exists() ? 'none'
          : names(snapshot.data(), this.device) ? 'this device' : 'another device');
      }
    }, () => {}); // the rows are followed as well, and they say what is wrong
  }

  /** On a second connection, so the person who does it stays signed in. */
  async createLogin(email: string, password: string, account: string): Promise<void> {
    const app = initializeApp(this.options, `account-maker-${Date.now()}`);
    try {
      const auth = initializeAuth(app, { persistence: inMemoryPersistence });
      connectAuthEmulator(auth, this.emulator, { disableWarnings: true });
      const { user } = await asked(createUserWithEmailAndPassword(auth, email.trim(), password));
      try {
        await answer(setDoc(this.link(user.uid), { userId: account }));
      } catch (error) {
        // A login that belongs to no account would only stand in the way of the next attempt.
        await user.delete().catch(() => {});
        throw error instanceof Refused ? new Problem('Your account is not allowed to do that.') : error;
      }
    } finally {
      await deleteApp(app);
    }
  }

  sendPasswordReset(email: string): Promise<void> {
    return asked(sendPasswordResetEmail(this.auth, email.trim()));
  }

  async changePassword(current: string, next: string): Promise<void> {
    const user = this.auth.currentUser as User;
    try {
      await asked(reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email!, current)));
    } catch (error) {
      throw error instanceof Problem && error.message === WRONG
        ? new Problem('Your current password is not correct.') : error;
    }
    await asked(updatePassword(user, next));
  }

  private session(uid: string) {
    return doc(this.db, `festivals/main/sessions/${uid}`);
  }

  private link(uid: string) {
    return doc(this.db, `festivals/main/links/${uid}`);
  }
}

/** Faculty can see with it that nobody is on an old version any more (plan, section 6). */
function deviceName(): string {
  const device = /iPhone|iPad|Android|Windows|Macintosh|Linux/.exec(navigator.userAgent)?.[0];
  return `${device === 'Macintosh' ? 'Mac' : device ?? 'Browser'} (web ${__APP_VERSION__})`;
}

const WRONG = 'Wrong email or password.';

/** Waits for Firebase Authentication and says what went wrong in the words of the app. */
async function asked<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Unavailable('No answer in time.')), TIMEOUT);
  });
  try {
    return await Promise.race([request, late]);
  } catch (error) {
    switch ((error as { code?: unknown }).code) {
      case undefined:
        throw error;
      case 'auth/network-request-failed':
        throw new Unavailable('No connection.');
      case 'auth/too-many-requests':
        throw new Problem('There were too many attempts. Wait a few minutes, then try again.');
      case 'auth/email-already-in-use':
        throw new Problem('An online account with this email already exists.');
      case 'auth/weak-password':
        throw new Problem('This password is too weak. Choose a longer one.');
      default:
        // One text for everything else, so nobody learns which emails have an account.
        throw new Problem(WRONG);
    }
  } finally {
    clearTimeout(timer);
  }
}
