import type { TableName } from '../data/schema';
import type { Change } from './change';

/** The server as the sync engine sees it. Cloud Firestore in the app, a list in the tests. */
export interface RemoteStore {
  /**
   * Stores a change, but only if the server's copy still has the revision this device last
   * saw (0: the device believes the row is new). Returns the new revision.
   * Throws Conflict, Refused or Unavailable.
   */
  push(change: Change, baseRev: number): Promise<number>;

  /**
   * The questions this device may ask, by name. Each has its own memory of how far it has
   * been answered, so none can skip what another one has not delivered yet.
   */
  sources(): string[];

  /** What one of the sources has to say after the given revision. */
  changesSince(source: string, rev: number): Promise<Batch>;

  /** The server's copy of a row (a removal if it was removed), or null. */
  get(table: TableName, key: string): Promise<Change | null>;

  /** True when a complete festival is online. */
  ready(): Promise<boolean>;
}

/** An answer of one source. */
export interface Batch {
  source: string;
  /** The source has now told everything up to this revision. */
  upTo: number;
  changes: Change[];
}

/** Someone else changed the row first. */
export class Conflict extends Error {
  constructor(readonly current: Change) {
    super('Someone else changed this record first.');
  }
}

/** The server's rules said no. */
export class Refused extends Error {}

/** No connection, or no answer. The change stays in the queue. */
export class Unavailable extends Error {}
