import type { LocalDb } from '../data/localDb';
import type { Batch, RemoteStore } from '../sync/remoteStore';
import { SyncEngine } from '../sync/syncEngine';

/** A server that can also announce changes while the app is open. */
export interface LiveRemoteStore extends RemoteStore {
  listen(since: (source: string) => number, heard: (batch: Batch) => void,
    failed: (message: string) => void): () => void;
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
}

const RELISTEN_AFTER = 30_000;

/** 5, 10, 20, 40 seconds, then every minute. */
export function retryDelay(failures: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.min(failures - 1, 4));
}

/**
 * Keeps the app up to date by itself, as cloud/Cloud.java does: it connects, listens while the
 * app is on the screen, sends what is waiting, and tries again after a failure. Logging in and
 * out is added in stage 3.
 */
export class Cloud {
  readonly engine: SyncEngine;
  private readonly listeners = new Set<() => void>();
  private stopRows: (() => void) | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private relisten: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private visible = false;
  private busy = false;
  private again = false;
  private listenerProblem = '';
  private festivalOnline: boolean | null = null;
  private connectProblem = '';
  private current: CloudStatus;

  constructor(private readonly db: LocalDb, private readonly store: LiveRemoteStore,
    private online = true) {
    this.engine = new SyncEngine(db, store);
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
      void this.exchange();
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
    this.changed();
    if (online) {
      void this.exchange();
    }
  }

  /** Something was saved: send it soon. Several saves in a row cause one exchange. */
  requestSync(): void {
    void this.exchange();
  }

  private async exchange(): Promise<void> {
    if (!this.visible || this.busy) {
      this.again = this.busy;
      return;
    }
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
        if (!this.stopRows) {
          this.startListening();
        }
        succeeded = this.db.pendingCount() === 0 || await this.engine.sync();
      }
    } catch (error) {
      this.connectProblem = error instanceof Error ? error.message : String(error);
    } finally {
      this.busy = false;
    }
    if (this.again) {
      this.again = false;
      void this.exchange();
    } else if (succeeded) {
      this.failures = 0;
    } else if (this.visible) {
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

  private startListening(): void {
    this.stopListening();
    if (!this.visible) {
      return;
    }
    this.listenerProblem = '';
    this.stopRows = this.store.listen((source) => this.engine.cursor(source), (batch) => {
      this.engine.apply(batch).catch((error: unknown) => {
        this.listenerFailed(error instanceof Error ? error.message : String(error));
      });
    }, (message) => this.listenerFailed(message));
    this.changed();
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
  }

  private read(): CloudStatus {
    const { connected, pending, lastSync, lastError } = this.engine.status();
    return {
      online: this.online, connected, pending, lastSync, syncing: this.busy,
      festivalOnline: connected ? true : this.festivalOnline,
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
