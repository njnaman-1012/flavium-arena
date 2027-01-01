import type { LocalDb } from '../data/localDb';
import { Problem, roleLabel, type Account, type Role, type Viewer } from '../model/access';
import { festivalOf } from '../model/festival';
import { Refused, Unavailable } from '../sync/remoteStore';
import type { SyncEngine } from '../sync/syncEngine';
import type { Scope } from './firestoreRemoteStore';
import type { Identity } from './identity';
import { dropKey, hasLocked, lock, makeKey, unlock } from './locker';

/** The sign-in of this phone. The role is not in it: it is read from the account every time. */
interface Who {
  uid: string;
  account: string;
  email: string;
}

/** What the session needs of the exchange with the server. */
export interface Exchange {
  engine: SyncEngine;
  isOnline(): boolean;
  /** Nothing is sent, received or listened to while this runs. */
  alone<T>(work: () => Promise<T>): Promise<T>;
  setScope(scope: Scope | null): void;
  /** Ask the server with the new scope from now on. */
  listenAgain(): void;
  changed(): void;
}

const WHO = 'who';
const LAST_SEEN = 'last_seen';
/** 1 while the rows here are not yet those that the account may see. */
const RELOAD = 'reload';
const IDLE = 7 * 24 * 60 * 60 * 1000;
/** "In use" is noted at most this often. */
const NOTE_AFTER = 10 * 60 * 1000;

/** A Coach whose rows are refused again and again does not cause one reading after the other. */
const ASK_SPORTS_AFTER = 20_000;

const ENDED = 'You have been logged out. Log in again to continue.';
const EXPIRED = 'Your session expired because it was not used for a long time. Log in again.';
const ELSEWHERE = 'You have been logged out because this account signed in on another device.';
const DEACTIVATED = 'This account has been deactivated. Contact the Faculty in charge.';

const changes = (n: number): string => (n === 1 ? '1 change' : `${n} changes`);

/**
 * Who is logged in, as auth/Session.java and the second half of cloud/Cloud.java. An account is
 * logged in on one device; it is logged out after seven days without use; and after a logout,
 * whatever its reason, only public data stays on the phone.
 */
export class Session {
  /** What the person has to be told, until a screen shows it. */
  private readonly messages: string[] = [];
  /** True once the server confirmed that the account is signed in on this device. */
  private confirmed = false;
  private stopFollowing: (() => void) | null = null;
  private beginning: Promise<void> | null = null;
  private entering = false;
  private leaving = false;
  private following = false;
  private asking = false;
  private askedSports = 0;

  constructor(private readonly db: LocalDb, private readonly identity: Identity,
    private readonly exchange: Exchange) {}

  // ------------------------------------------------------------------ who it is

  private who(): Who | undefined {
    return this.db.kept(WHO) as Who | undefined;
  }

  /** The id for the modules of manage/. */
  id(): string | null {
    return this.who()?.account ?? null;
  }

  /** The person as the screens show them, with their own address. */
  viewer(): Viewer {
    const who = this.who();
    const account = who && festivalOf(this.db).account(who.account);
    return account ? { ...account, email: who.email } : null;
  }

  takeMessages(): string[] {
    return this.messages.splice(0);
  }

  messageCount(): number {
    return this.messages.length;
  }

  // ------------------------------------------------------------------ while the app runs

  /** Once, before anything is exchanged: is the sign-in of last time still good? */
  begin(): Promise<void> {
    this.beginning ??= this.compare();
    return this.beginning;
  }

  private async compare(): Promise<void> {
    const [uid, who] = [await this.identity.ready(), this.who()];
    const unfinished = who && this.db.number(RELOAD) === 1 && !this.viewer();
    if (who && (who.uid !== uid || unfinished)) {
      await this.leave(ENDED);
    } else if (!who && uid) {
      await this.identity.signOut(); // the app was closed in the middle of a login or logout
    } else if (who) {
      this.applyScope();
      await this.checkIdle();
    }
    this.identity.onEnded(() => {
      if (!this.entering) {
        void this.leave(ENDED);
      }
    });
  }

  /** The app is in front again. */
  async used(): Promise<void> {
    await this.begin();
    await this.checkIdle();
    if (this.who() && this.exchange.isOnline()) {
      void this.identity.check(); // the login may have been deleted or blocked meanwhile
    }
  }

  private async checkIdle(): Promise<void> {
    if (!this.who()) {
      return;
    }
    const [now, seen] = [Date.now(), this.db.number(LAST_SEEN)];
    if (now - seen > IDLE) {
      await this.leave(EXPIRED);
    } else if (Math.abs(now - seen) > NOTE_AFTER) {
      this.db.setNumber(LAST_SEEN, now);
    }
  }

  /** Hears when the account signs in somewhere else. Goes with the listening to the rows. */
  follow(): void {
    this.unfollow();
    const who = this.who();
    if (!who) {
      return;
    }
    this.stopFollowing = this.identity.follow(who.uid, (holder) => {
      this.confirmed = holder === 'this device';
      if (holder === 'another device') {
        void this.leave(ELSEWHERE);
      } else if (holder === 'none') {
        this.confirm(who.uid).catch(() => {}); // asked again before anything is sent
      }
    });
  }

  unfollow(): void {
    this.stopFollowing?.();
    this.stopFollowing = null;
    this.confirmed = false;
  }

  /**
   * Before sending: the server refuses every change while the session record is missing or names
   * another device, and a refused change is given up. So this throws when it is not sure.
   */
  async ensure(): Promise<void> {
    const who = this.who();
    if (who && !this.confirmed && this.db.pendingCount() > 0) {
      await this.confirm(who.uid);
    }
  }

  private async confirm(uid: string): Promise<void> {
    this.confirmed = await this.identity.keep(uid);
    if (!this.confirmed) {
      void this.leave(ELSEWHERE);
      throw new Unavailable(ELSEWHERE);
    }
  }

  /**
   * A change was refused. That says something about the change only while this phone has the
   * account and the account is active; otherwise it is kept, and locked with the logout.
   */
  async beforeGivingUp(): Promise<void> {
    const who = this.who();
    if (who) {
      await this.confirm(who.uid);
      if (!(await this.identity.profile(who.account))?.active) {
        void this.leave(DEACTIVATED);
        throw new Unavailable(DEACTIVATED);
      }
    }
  }

  /** The server refused to show rows: asks who this account is now, which everyone may read. */
  async askAgain(): Promise<void> {
    const who = this.who();
    if (!who || this.entering || this.leaving || this.asking) {
      return;
    }
    this.asking = true;
    try {
      const now = await this.identity.profile(who.account);
      const before = this.scopeNow();
      if (this.who()?.uid !== who.uid || this.leaving) {
        return;
      }
      if (!now?.active) {
        await this.leave(DEACTIVATED);
        return;
      }
      // Nobody but the coach themself may read which sports they have: read again, without any.
      const sports = now.role === 'COACH' && Date.now() - this.askedSports > ASK_SPORTS_AFTER;
      if (now.role !== before?.role || now.branchId !== before.branchId || sports) {
        this.askedSports = sports ? Date.now() : this.askedSports;
        this.applyScope({ uid: who.uid, role: now.role as Role, branchId: now.branchId, sportIds: [] });
        this.db.setNumber(RELOAD, 1);
        this.exchange.listenAgain();
      }
    } finally {
      this.asking = false;
    }
  }

  /** Asked after receiving and before sending. */
  maySend = (): boolean => !this.who() || this.scopeNow()?.role !== null;

  /**
   * What may be read depends on the account: its role, its branch and its sports. When another
   * device changes any of these, this one asks for what has become visible, and gives up what
   * it may not see any more.
   */
  async followAccount(): Promise<void> {
    if (!this.who() || this.entering || this.leaving || this.following) {
      return;
    }
    this.following = true;
    try {
      if (this.db.number(RELOAD) === 0) {
        const scope = this.scopeNow()!;
        if (scope.role === null) {
          await this.leave(DEACTIVATED);
          return;
        }
        if (JSON.stringify(scope) !== this.scope) {
          this.applyScope();
          this.db.setNumber(RELOAD, 1);
          this.exchange.listenAgain();
        }
      }
      // What is waiting goes first: everything here is replaced.
      if (this.db.number(RELOAD) === 1 && this.db.pendingCount() === 0) {
        await this.exchange.alone(() => this.reload());
      }
    } finally {
      this.following = false;
    }
  }

  private async reload(): Promise<void> {
    if (this.who() && await this.exchange.engine.replaceWithServerView()) {
      await this.readNewSources();
      this.db.setNumber(RELOAD, undefined);
    }
  }

  /** Only after the first answer is it known which sports a Coach has. */
  private async readNewSources(): Promise<void> {
    if (JSON.stringify(this.scopeNow()) !== this.scope) {
      this.applyScope();
      await this.exchange.engine.pull();
    }
  }

  private scope = '';

  private scopeNow(): Scope | null {
    const who = this.who();
    if (!who) {
      return null;
    }
    const account = festivalOf(this.db).account(who.account);
    return account?.active
      ? { uid: who.uid, role: account.role, branchId: account.branchId, sportIds: account.sportIds }
      : { uid: who.uid, role: null, branchId: null, sportIds: [] };
  }

  private applyScope(scope: Scope | null = this.scopeNow()): void {
    this.scope = JSON.stringify(scope);
    this.exchange.setScope(scope);
  }

  // ------------------------------------------------------------------ logging in

  /**
   * Firebase checks the password; the festival says which account that is; the role must be the
   * chosen one. Null: the account is signed in on another device, and "takeOver" was not given.
   */
  async signIn(email: string, password: string, role: Role, takeOver: boolean): Promise<Account | null> {
    await this.begin();
    if (this.who()) {
      throw new Problem('Log out first.');
    }
    if (!this.exchange.isOnline()) {
      throw new Unavailable('No connection.');
    }
    this.entering = true;
    try {
      return await this.exchange.alone(() => this.enter(email, password, role, takeOver));
    } finally {
      this.entering = false;
      this.exchange.changed();
    }
  }

  private async enter(email: string, password: string, role: Role, takeOver: boolean):
  Promise<Account | null> {
    const key = makeKey(this.db, password); // takes a moment, like the questions to the server
    key.catch(() => {});
    const uid = await this.identity.signIn(email, password);
    let person: Viewer = null;
    try {
      const account = await this.identity.accountOf(uid);
      if (account === null) {
        throw new Problem('This sign-in is not an account of the festival yet. Ask Faculty to add it.');
      }
      const profile = await this.identity.profile(account);
      if (profile?.role !== role) {
        throw new Problem(`This account is not registered as ${roleLabel(role)}. Go back and choose `
          + 'the role you were given.');
      }
      if (!profile.active) {
        throw new Problem(DEACTIVATED);
      }
      if (!await this.identity.take(uid, takeOver)) {
        return null;
      }
      const keepKey = await key;
      // From here on the phone may hold private rows, so it must know whose they are.
      this.db.transaction(() => {
        keepKey();
        this.db.setKept(WHO, { uid, account, email: email.trim() } satisfies Who);
        this.db.setNumber(LAST_SEEN, Date.now());
        this.db.setNumber(RELOAD, 1);
      });
      this.applyScope({ uid, role, branchId: profile.branchId, sportIds: [] });
      if (!await this.exchange.engine.enter()) {
        throw new Unavailable('The festival is not online.');
      }
      await this.readNewSources();
      const here = this.viewer();
      if (!here) {
        throw new Problem('This account is not part of the festival on this device yet. Synchronise '
          + 'and try again.');
      }
      this.db.setNumber(RELOAD, undefined);
      await this.takeBack(password);
      await this.db.saved();
      person = here;
      return person;
    } finally {
      if (!person) {
        await this.clear(uid, null).catch(() => {});
      }
    }
  }

  /** Changes of an earlier logout that are still locked, because the password is a new one. */
  hasLocked(): boolean {
    const who = this.who();
    return who !== undefined && hasLocked(this.db, who.uid);
  }

  /** False when it is not the password they were locked with. */
  async takeBack(password: string): Promise<boolean> {
    const { back, lost } = await unlock(this.db, this.who()!.uid, password);
    if (back > 0) {
      this.say(`${changes(back)} from before you logged out ${back === 1 ? 'is' : 'are'} being sent now.`);
    }
    if (lost > 0) {
      this.say(`${changes(lost)} from before you logged out could not be used any more, because the `
        + 'festival has changed since.');
    }
    return back + lost > 0;
  }

  // ------------------------------------------------------------------ logging out

  /** Before a logout: sends what it can. Returns how many changes are still waiting. */
  async sendLast(): Promise<number> {
    if (this.db.pendingCount() > 0 && this.exchange.isOnline()) {
      await this.exchange.alone(async () => {
        await this.ensure();
        await this.exchange.engine.sync(this.maySend);
      }).catch(() => {});
    }
    return this.db.pendingCount();
  }

  signOut(): Promise<void> {
    return this.leave(null);
  }

  /** "why" is shown to the person; null when they asked for it themselves. */
  private async leave(why: string | null): Promise<void> {
    const who = this.who();
    if (!who || this.leaving) {
      return;
    }
    this.leaving = true;
    try {
      await this.exchange.alone(() => this.clear(who.uid, why));
    } finally {
      this.leaving = false;
      this.exchange.changed();
    }
  }

  /** The phone first, so that nothing private stays even if the rest does not work. */
  private async clear(uid: string, why: string | null): Promise<void> {
    this.unfollow();
    const waiting = this.db.pendingCount();
    const forget = () => {
      this.db.setKept(WHO, undefined);
      dropKey(this.db);
      this.db.setNumber(LAST_SEEN, undefined);
      this.db.setNumber(RELOAD, undefined);
    };
    if (!this.who()) {
      // A login that was refused: nothing of the account is here.
    } else if (waiting > 0) {
      const putAway = await lock(this.db, uid);
      await this.exchange.engine.startOver(() => { putAway(); forget(); });
    } else {
      await this.exchange.engine.keepPublicOnly(forget);
    }
    this.applyScope(null);
    if (why) {
      this.say(why + (waiting === 0 ? '' : `\n\n${changes(waiting)} had not reached the server yet. `
        + 'They are locked on this phone. Log in here with the same account to send them.'));
    }
    await this.db.saved();
    if (this.exchange.isOnline()) {
      // Only this device's own record: after a takeover it belongs to the new device.
      await this.identity.release(uid).catch(() => {});
    }
    await this.identity.signOut();
  }

  private say(text: string): void {
    this.messages.push(text);
    this.exchange.changed();
  }

  // ------------------------------------------------------------------ passwords and logins

  /** Gives an account its online login. The server links it only to an account it knows. */
  async createLogin(email: string, password: string, account: string): Promise<void> {
    const sent = this.exchange.isOnline() && await this.exchange.alone(async () => {
      await this.ensure();
      return this.exchange.engine.sync(this.maySend);
    });
    if (!sent) {
      throw new Unavailable('No connection.');
    }
    if (!this.db.get('users', account)) {
      throw new Problem('This account no longer exists.'); // the server did not accept it
    }
    await this.identity.createLogin(email, password, account);
  }

  sendPasswordReset(email: string): Promise<void> {
    return this.identity.sendPasswordReset(email);
  }

  async changePassword(current: string, next: string): Promise<void> {
    const keepKey = await makeKey(this.db, next);
    await this.identity.changePassword(current, next);
    keepKey();
  }

  /** What went wrong, in the words of the Android app. */
  explain(error: unknown): string {
    if (error instanceof Unavailable) {
      return this.exchange.isOnline()
        ? 'The connection is too slow right now. Try again in a moment.'
        : 'No internet connection. Try again when you are online.';
    }
    if (error instanceof Refused) {
      return 'Your account is not allowed to do that.';
    }
    return error instanceof Problem ? error.message
      : 'Something went wrong and this could not be completed.';
  }
}
