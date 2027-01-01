import type { LocalDb } from '../data/localDb';
import { Refused, type Batch, type RemoteStore } from '../sync/remoteStore';
import { SyncEngine } from '../sync/syncEngine';
import type { Scope } from './firestoreRemoteStore';
import type { Identity } from './identity';
import { Session } from './session';

/** A server that can also announce changes while the app is open. */
export interface LiveRemoteStore extends RemoteStore {
  setScope(scope: Scope | null): void;
  listen(since: (source: string) => number, heard: (batch: Batch) => void,
    failed: (message: string, refused: boolean) => void): () => void;
}

export interface CloudStatus {
  online: boolean;
  connected: boolean;
  /** null while it is not known whether a festival is online. */
  festivalOnline: boolean | null;
  syncing: boolean;
  pending: number;
  lastSync: number;
  /** Why the last exchange or the live updates stopped, or "". */
  problem: string;
  /** How many things the person should be told: see takeNotices(). */
  notices: number;
}

const RELISTEN_AFTER = 30_000;

/** 5, 10, 20, 40 seconds, then every minute. */
export function retryDelay(failures: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.min(failures - 1, 4));
}

/**
 * Keeps the app up to date by itself, as cloud/Cloud.java does: it connects, listens while the
 * app is on the screen, sends what is waiting, and tries again after a failure. Who is logged
 * in is the business of session.ts.
 */
export class Cloud {
  readonly engine: SyncEngine;
  readonly session: Session;
  private readonly listeners = new Set<() => void>();
  private stopRows: (() => void) | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private relisten: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private visible = false;
  /** It is known who is logged in. */
  private begun = false;
  private busy = false;
  private again = false;
  /** The exchange that runs now, and how many want to be alone. */
  private running: Promise<void> = Promise.resolve();
  private held = 0;
  private line: Promise<unknown> = Promise.resolve();
  /** While it runs, the account is not looked at again: reading its rows just failed. */
  private later: ReturnType<typeof setTimeout> | undefined;
  private listenerProblem = '';
  private festivalOnline: boolean | null = null;
  private connectProblem = '';
  private current: CloudStatus;

  constructor(private readonly db: LocalDb, private readonly store: LiveRemoteStore,
    identity: Identity, private online = true) {
    this.engine = new SyncEngine(db, store);
    this.session = new Session(db, identity, {
      engine: this.engine, isOnline: () => this.online, alone: (work) => this.alone(work),
      setScope: (scope) => store.setScope(scope), changed: () => this.changed(),
      listenAgain: () => { this.stopListening(); this.requestSync(); },
    });
    this.engine.beforeGivingUp = () => this.session.beforeGivingUp();
    this.current = this.read();
    db.subscribe(() => this.changed());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The same object until something changes. */
  status = (): CloudStatus => this.current;

  /** The app came to the front. */
  foreground(): void {
    if (!this.visible) {
      this.visible = true;
      this.failures = 0;
      void this.session.used().catch(() => {}).then(() => {
        this.begun = true;
        return this.exchange();
      });
    }
  }

  /** The app is no longer on the screen: iOS stops it anyway. */
  background(): void {
    this.visible = false;
    clearTimeout(this.retry);
    clearTimeout(this.relisten);
    this.stopListening();
  }

  setOnline(online: boolean): void {
    this.online = online;
    this.failures = 0;
    if (online) {
      void this.exchange();
    } else {
      // What was true before the interruption is asked again after it: who has the account now.
      clearTimeout(this.retry);
      clearTimeout(this.relisten);
      this.stopListening();
    }
    this.changed();
  }

  /** Something was saved: send it soon. Several saves in a row cause one exchange. */
  requestSync(): void {
    void this.exchange();
  }

  /** What the person should be told: conflicts, refusals, the end of a session. Once. */
  takeNotices(): string[] {
    const all = [...this.session.takeMessages(), ...this.engine.takeNotices()];
    this.changed();
    return all;
  }

  /** Waits for the exchange that is running; the next one waits until "work" is done. */
  private async alone<T>(work: () => Promise<T>): Promise<T> {
    this.held++;
    clearTimeout(this.retry);
    clearTimeout(this.relisten);
    this.stopListening();
    const turn = this.line.then(async () => {
      await this.running;
      return work();
    });
    this.line = turn.catch(() => {});
    try {
      return await turn;
    } finally {
      this.held--;
      void this.exchange();
    }
  }

  private exchange(): Promise<void> {
    if (!this.visible || !this.online || !this.begun || this.busy || this.held > 0) {
      this.again ||= this.busy;
      return Promise.resolve();
    }
    this.running = this.exchangeNow();
    return this.running;
  }

  private async exchangeNow(): Promise<void> {
    this.busy = true;
    clearTimeout(this.retry);
    this.changed();
    let succeeded = false;
    try {
      if (!this.engine.isConnected()) {
        this.festivalOnline = await this.engine.connect();
        this.connectProblem = '';
      }
      if (this.engine.isConnected()) {
        // While the live updates run they deliver everything that is new, so the server is
        // asked separately only when there is something to send. That saves reads.
        if (!this.stopRows && this.held === 0) {
          this.startListening();
        }
        await this.session.ensure();
        succeeded = this.db.pendingCount() === 0 || await this.engine.sync(this.session.maySend);
      }
    } catch (error) {
      this.connectProblem = error instanceof Error ? error.message : String(error);
      if (error instanceof Refused) {
        this.refused();
      }
    } finally {
      this.busy = false;
    }
    if (succeeded) {
      this.connectProblem = '';
    }
    void this.followAccount();
    if (this.held > 0) {
      this.again = false; // whoever waits starts the next exchange
    } else if (this.again) {
      this.again = false;
      void this.exchange();
    } else if (succeeded) {
      this.failures = 0;
    } else if (this.visible && this.online) {
      this.failures++;
      // Nothing is online yet: no hurry, as on Android. But a first visitor in front of an empty
      // screen should not wait for five seconds because one request was lost.
      const wait = this.festivalOnline === false ? 30_000
        : this.engine.isConnected() ? retryDelay(this.failures)
          : Math.min(1000 * this.failures, retryDelay(this.failures));
      this.retry = setTimeout(() => void this.exchange(), wait);
    }
    this.changed();
  }

  /** What just arrived can have changed the account of this person. */
  private async followAccount(): Promise<void> {
    if (this.later !== undefined) {
      return;
    }
    await this.session.followAccount().catch((error: unknown) => {
      this.connectProblem = error instanceof Error ? error.message : String(error);
      this.later = setTimeout(() => {
        this.later = undefined;
        void this.followAccount();
      }, RELISTEN_AFTER);
      this.changed();
    });
  }

  private startListening(): void {
    this.stopListening();
    if (!this.visible || !this.online || this.held > 0) {
      return;
    }
    this.listenerProblem = '';
    this.stopRows = this.store.listen((source) => this.engine.cursor(source), (batch) => {
      this.engine.apply(batch).then(() => this.followAccount()).catch((error: unknown) => {
        this.listenerFailed(error instanceof Error ? error.message : String(error));
      });
    }, (message, refused) => {
      this.listenerFailed(message);
      if (refused) {
        this.refused();
      }
    });
    this.session.follow();
    this.changed();
  }

  /**
   * The server does not show this account its rows any more. It was closed, or its role, branch
   * or sports are others now, and the row that says so is one of those that do not come.
   */
  private refused(): void {
    this.session.askAgain().catch(() => {}); // the next attempt comes by itself
  }

  /** A listener that failed has stopped. Start it again in half a minute. */
  private listenerFailed(message: string): void {
    this.stopListening();
    this.listenerProblem = message;
    clearTimeout(this.relisten);
    this.relisten = setTimeout(() => this.startListening(), RELISTEN_AFTER);
    this.changed();
  }

  private stopListening(): void {
    this.stopRows?.();
    this.stopRows = null;
    this.session.unfollow();
  }

  private read(): CloudStatus {
    const { connected, pending, lastSync, lastError } = this.engine.status();
    return {
      online: this.online, connected, pending, lastSync, syncing: this.busy,
      festivalOnline: connected ? true : this.festivalOnline,
      notices: this.engine.noticeCount() + this.session.messageCount(),
      problem: lastError || this.listenerProblem || this.connectProblem,
    };
  }

  private changed(): void {
    const next = this.read();
    const names = Object.keys(next) as (keyof CloudStatus)[];
    if (names.some((name) => next[name] !== this.current[name])) {
      this.current = next;
      this.listeners.forEach((listener) => listener());
    }
  }
}
