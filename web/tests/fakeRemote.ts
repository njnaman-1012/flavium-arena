import type { TableName } from '../src/data/schema';
import { change, type Change } from '../src/sync/change';
import {
  Conflict, Refused, Unavailable, type Batch, type RemoteStore,
} from '../src/sync/remoteStore';

/** A server in memory, as FakeRemote.java: several devices of a test can share it. */
export class FakeRemote implements RemoteStore {
  private readonly rows = new Map<string, Change>();
  private revision = 0;
  /** While true the server cannot be reached. */
  offline = false;
  /** Decides what this server refuses, as its rules would. */
  refuses: (row: Change, current: Change | undefined) => boolean = () => false;
  /** How many changes were accepted, to prove that nothing is stored twice. */
  accepted = 0;
  /** When set: the connection drops once this many changes have been accepted. */
  dropAfter = Infinity;
  isReady = true;
  /** Runs while a device waits for the answer to a push. */
  duringPush: () => void = () => {};
  /** How often the server was asked for changes. */
  asked = 0;

  sources(): string[] {
    return ['all'];
  }

  async push(row: Change, baseRev: number): Promise<number> {
    await Promise.resolve();
    if (this.offline || this.accepted >= this.dropAfter) {
      throw new Unavailable('No connection.');
    }
    const id = `${row.table}:${row.key}`;
    const current = this.rows.get(id);
    if ((current?.rev ?? 0) !== baseRev) {
      throw new Conflict(current ?? change(row.table, row.key, null));
    }
    if (this.refuses(row, current)) {
      throw new Refused('Not allowed.');
    }
    this.rows.set(id, { ...row, rev: ++this.revision });
    const rev = this.revision;
    this.accepted++;
    this.duringPush();
    return rev;
  }

  async changesSince(source: string, rev: number): Promise<Batch> {
    await this.reach();
    this.asked++;
    return {
      source, upTo: Math.max(rev, this.revision),
      changes: this.all().filter((row) => row.rev > rev).sort((a, b) => a.rev - b.rev),
    };
  }

  async get(table: TableName, key: string): Promise<Change | null> {
    await this.reach();
    return this.rows.get(`${table}:${key}`) ?? null;
  }

  async ready(): Promise<boolean> {
    await this.reach();
    return this.isReady;
  }

  all(): Change[] {
    return [...this.rows.values()];
  }

  private async reach(): Promise<void> {
    await Promise.resolve();
    if (this.offline) {
      throw new Unavailable('No connection.');
    }
  }
}
