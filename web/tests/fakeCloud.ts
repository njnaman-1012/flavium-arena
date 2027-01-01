import type { LiveRemoteStore } from '../src/cloud/cloud';
import type { Scope } from '../src/cloud/firestoreRemoteStore';
import type { Holder, Identity, Profile } from '../src/cloud/identity';
import { Problem } from '../src/model/access';
import type { Change } from '../src/sync/change';
import { publicCopy } from '../src/sync/publicView';
import { Unavailable, type Batch } from '../src/sync/remoteStore';
import { visitorView } from '../src/sync/visitorView';
import { FakeRemote } from './fakeRemote';

/** FakeRemote that can also announce changes. */
export class LiveFake extends FakeRemote implements LiveRemoteStore {
  listening = 0;
  scope: Scope | null = null;
  heard: (batch: Batch) => void = () => {};
  failed: (message: string, refused: boolean) => void = () => {};

  setScope(scope: Scope | null): void {
    this.scope = scope;
  }

  listen(_: unknown, heard: (batch: Batch) => void, failed: (message: string, refused: boolean) => void) {
    this.listening++;
    this.heard = heard;
    this.failed = failed;
    return () => { this.listening--; };
  }
}

/** The same with the two views of a visitor and of an organiser. */
export class RoleFake extends LiveFake {
  override sources(): string[] {
    return this.scope?.role ? ['public', `all ${this.scope.role} ${this.scope.sportIds}`] : ['visitor'];
  }

  override async changesSince(source: string, rev: number): Promise<Batch> {
    const batch = await super.changesSince(source, rev);
    const view = (row: Change) => {
      const open = publicCopy(row);
      return source === 'visitor' ? open && visitorView(open) : source === 'public' ? open : row;
    };
    return { ...batch, changes: batch.changes.map(view).filter((row) => row !== null) };
  }
}

/** The accounts of Firebase and the session records, shared by the devices of a test. */
export class FakeAccounts {
  passwords = new Map<string, { uid: string; password: string }>();
  links = new Map<string, string>();
  sessions = new Map<string, string>();
  profiles = new Map<string, Profile>();
  followers = new Set<() => void>();

  hold(uid: string, device: string | undefined): void {
    if (device === undefined) {
      this.sessions.delete(uid);
    } else {
      this.sessions.set(uid, device);
    }
    this.followers.forEach((follower) => follower());
  }
}

export class FakeIdentity implements Identity {
  uid: string | null = null;
  offline = false;
  ended: () => void = () => {};

  constructor(private readonly all = new FakeAccounts(), private readonly device = 'this') {}

  private async reach(): Promise<void> {
    await Promise.resolve();
    if (this.offline) {
      throw new Unavailable('No connection.');
    }
  }

  ready = async () => this.uid;
  onEnded(ended: () => void): void { this.ended = ended; }
  check = async () => {};

  async signIn(email: string, password: string): Promise<string> {
    await this.reach();
    const found = this.all.passwords.get(email);
    if (found?.password !== password) {
      throw new Problem('Wrong email or password.');
    }
    this.uid = found.uid;
    return found.uid;
  }

  async signOut(): Promise<void> {
    if (this.uid !== null) {
      this.uid = null;
      this.ended();
    }
  }

  async accountOf(uid: string): Promise<string | null> {
    await this.reach();
    return this.all.links.get(uid) ?? null;
  }

  async profile(account: string): Promise<Profile | null> {
    await this.reach();
    return this.all.profiles.get(account) ?? null;
  }

  async take(uid: string, evenIfElsewhere: boolean): Promise<boolean> {
    await this.reach();
    const holder = this.all.sessions.get(uid);
    if (holder !== undefined && holder !== this.device && !evenIfElsewhere) {
      return false;
    }
    this.all.hold(uid, this.device);
    return true;
  }

  async keep(uid: string): Promise<boolean> {
    await this.reach();
    if (!this.all.sessions.has(uid)) {
      this.all.hold(uid, this.device);
    }
    return this.all.sessions.get(uid) === this.device;
  }

  async release(uid: string): Promise<void> {
    await this.reach();
    if (this.all.sessions.get(uid) === this.device) {
      this.all.hold(uid, undefined);
    }
  }

  follow(uid: string, heard: (holder: Holder) => void): () => void {
    const tell = () => {
      const holder = this.all.sessions.get(uid);
      if (!this.offline) {
        heard(holder === undefined ? 'none' : holder === this.device ? 'this device' : 'another device');
      }
    };
    this.all.followers.add(tell);
    queueMicrotask(tell);
    return () => this.all.followers.delete(tell);
  }

  createLogin = async () => {};
  sendPasswordReset = async () => {};

  async changePassword(current: string, next: string): Promise<void> {
    await this.reach();
    const mine = [...this.all.passwords.values()].find((entry) => entry.uid === this.uid)!;
    if (mine.password !== current) {
      throw new Problem('Your current password is not correct.');
    }
    mine.password = next;
  }
}
