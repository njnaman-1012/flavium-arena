import { ConstraintError, type Known, type LocalDb, type Queued } from '../data/localDb';
import { BELONGS_TO, SCHEMA, TABLES, type TableName } from '../data/schema';
import { change, sameContent, type Change } from './change';
import { publicCopy } from './publicView';
import { Conflict, Refused, Unavailable, type Batch, type RemoteStore } from './remoteStore';
import { visitorView } from './visitorView';

/**
 * Keeps the local database and the server the same, as sync/SyncEngine.java does on Android.
 *
 * The server is the authority. A local change is sent together with the revision of the row
 * this device last saw. If the server's copy has moved on, the change is refused, the server's
 * copy replaces the local one, and a notice says so. An old copy can never overwrite newer data.
 *
 * Different from Android, because of what was found there (docs/WEB_APP_PLAN.md, section 6):
 *   - each source of changes remembers for itself how far it has been read;
 *   - a row that arrives before the row it belongs to waits for it;
 *   - a refused removal is put back together with the row it belongs to, and nothing that the
 *     server refuses can hold up the rest of the queue;
 *   - goals or sets that were removed before a result became official are sent before it.
 *
 * The web app never puts a festival online: that was done once, from Android.
 */
export class SyncEngine {
  /** One exchange at a time; the next one waits for it. */
  private line: Promise<unknown> = Promise.resolve();
  private readonly notices: string[] = [];
  private readonly received = new Map<string, number>();
  /** Rows that came before the row they refer to, with the source they came from. */
  private readonly early = new Map<string, { source: string; change: Change }>();
  /** Early rows for which every source was asked once more: they get no second chance. */
  private readonly asked = new Set<string>();
  /** How far each source has been read while the app is running. */
  private readonly heard = new Map<string, number>();
  private problem = '';

  /**
   * Asked when the server refuses a change, before it is given up. It throws Unavailable when
   * the reason is not the change but this phone: the account signed in elsewhere or was closed.
   */
  beforeGivingUp: () => Promise<void> = () => Promise.resolve();

  constructor(private readonly db: LocalDb, private readonly remote: RemoteStore) {}

  // ------------------------------------------------------------------ state

  isConnected(): boolean {
    return this.db.number('link') === 1;
  }

  status(): { connected: boolean; pending: number; lastSync: number; lastError: string } {
    return {
      connected: this.isConnected(),
      pending: this.db.pendingCount(),
      lastSync: this.db.number('last_sync'),
      lastError: this.problem,
    };
  }

  /** How far a source has been applied; a listener starts after it. */
  cursor(source: string): number {
    return this.db.number(`cursor:${source}`);
  }

  /**
   * The revision of the last version of a row that came from the server while the app is
   * running, 0 for none. An edit screen can notice with it that somebody else changed the
   * record it shows.
   */
  lastReceived(table: TableName, key: string): number {
    return this.received.get(`${table}:${key}`) ?? 0;
  }

  /** What happened that the person should know. Asking clears the list. */
  takeNotices(): string[] {
    return this.notices.splice(0);
  }

  noticeCount(): number {
    return this.notices.length;
  }

  // ------------------------------------------------------------------ connecting

  /** Becomes part of the festival that is online. False when there is none yet. */
  connect(): Promise<boolean> {
    return this.inTurn(async () => {
      if (this.isConnected()) {
        return true;
      }
      if (!await this.remote.ready()) {
        return false;
      }
      await this.adopt();
      return true;
    });
  }

  /**
   * Replaces everything with exactly what the current sign-in may see. Used when the person
   * changes: after a logout only the public view stays. False, and nothing happens, while
   * changes are still waiting, because they would be lost.
   */
  replaceWithServerView(): Promise<boolean> {
    return this.inTurn(async () => this.isConnected() && this.db.pendingCount() === 0
      && await this.adopt());
  }

  /** At a login: the same, on a device that may not be connected yet. False as above. */
  enter(): Promise<boolean> {
    return this.inTurn(async () => this.db.pendingCount() === 0
      && (this.isConnected() || await this.remote.ready()) && await this.adopt());
  }

  /**
   * After a logout: keeps of every row what a visitor's phone keeps, without asking the server.
   * So nothing private stays behind, also when there is no connection. "also" belongs to it.
   */
  keepPublicOnly(also: () => void): Promise<void> {
    return this.inTurn(async () => {
      const upTo = Math.max(this.cursor('public'), this.cursor('visitor'));
      const rows = TABLES.flatMap((table) => this.db.all(table).map((row) => {
        const key = SCHEMA[table].key.map((column) => String(row[column])).join('|');
        const open = publicCopy(change(table, key, row, { rev: this.db.known(table, key)?.rev ?? 0 }));
        return open && visitorView(open);
      })).filter((row) => row !== null && !row.deleted);
      this.db.transaction(() => {
        also();
        this.db.withoutQueue(() => {
          this.empty();
          // What the public rows told so far counts for the visitor too: it is not read twice.
          this.applyRows([{ source: 'visitor', upTo, changes: rows as Change[] }], false);
          this.db.setNumber('cursor:visitor', upTo || undefined);
        });
      });
      this.early.clear();
      this.received.clear();
      this.notices.length = 0;
    });
  }

  /** Empties everything in one step with "also". The next connection loads the public part. */
  startOver(also: () => void): Promise<void> {
    return this.inTurn(async () => {
      this.db.transaction(() => {
        also();
        this.empty();
        this.db.setCapturing(false);
        this.db.setNumber('link', undefined);
      });
      this.notices.length = 0;
    });
  }

  private empty(): void {
    this.db.clear();
    for (const name of this.db.numbers()) {
      if (name.startsWith('cursor:')) {
        this.db.setNumber(name, undefined);
      }
    }
    this.early.clear();
    this.asked.clear();
    this.heard.clear();
    this.received.clear();
  }

  private async adopt(): Promise<boolean> {
    const batches = await this.readAll(() => 0);
    return this.db.transaction(() => {
      if (this.db.pendingCount() > 0) {
        return false; // something was saved while the server was answering
      }
      this.db.withoutQueue(() => {
        this.empty();
        this.applyRows(batches, true);
        this.remember(batches);
        this.db.setCapturing(true);
        this.db.setNumber('link', 1);
        this.db.setNumber('last_sync', Date.now());
      });
      return true;
    });
  }

  // ------------------------------------------------------------------ exchanging

  /**
   * One exchange: receive what is new, then send what is waiting. Receiving first means that a
   * change which lost to a newer version is dropped before it is sent. False, with the reason
   * in status().lastError, when the server could not be reached; everything stays queued.
   *
   * "maySend" is asked between the two: what just arrived can say that this account may not send
   * any more, and a change that is sent then would be refused and lost.
   */
  sync(maySend: () => boolean = () => true): Promise<boolean> {
    return this.inTurn(async () => {
      if (!this.isConnected()) {
        return false;
      }
      try {
        await this.pullNow();
        if (this.db.pendingCount() > 0 && maySend()) {
          await this.pushNow();
          await this.pullNow();
        }
        this.problem = '';
        this.db.setNumber('last_sync', Date.now());
        return true;
      } catch (error) {
        if (error instanceof Unavailable) {
          this.problem = error.message;
          return false;
        }
        throw error;
      }
    });
  }

  /** Asks every source for what is new. */
  pull(): Promise<void> {
    return this.inTurn(() => this.pullNow());
  }

  /** Sends the queue. Stops with Unavailable when the server cannot be reached. */
  pushPending(): Promise<number> {
    return this.inTurn(() => this.pushNow());
  }

  /** What a live listener delivered. An empty batch says that the source has caught up. */
  apply(batch: Batch): Promise<void> {
    return this.inTurn(async () => {
      // What was still on its way for the person before is not for the one who is here now.
      if (this.isConnected() && this.remote.sources().includes(batch.source)) {
        await this.applyBatches([batch], false);
        this.db.setNumber('last_sync', Date.now());
      }
    });
  }

  private async pullNow(): Promise<void> {
    await this.applyBatches(await this.readAll((source) => this.cursor(source)), true);
  }

  private readAll(since: (source: string) => number): Promise<Batch[]> {
    return Promise.all(this.remote.sources().map(
      (source) => this.remote.changesSince(source, since(source))));
  }

  // ------------------------------------------------------------------ sending

  private async pushNow(): Promise<number> {
    let sent = 0;
    for (const line of this.sendingOrder()) {
      if (await this.pushOne(line)) {
        sent++;
      }
    }
    return sent;
  }

  /**
   * Additions and changes, parents first; then removals, children first. Only what was removed
   * from a fixture before it became official goes first of all: afterwards the server would
   * say, rightly, that an official result does not change any more.
   */
  private sendingOrder(): Queued[] {
    const group = (line: Queued) => (!line.deleted ? 1 : this.becomesOfficial(line) ? 0 : 2);
    return this.db.queued().sort((a, b) => group(a) - group(b)
      || (a.deleted ? position(b.table) - position(a.table) : position(a.table) - position(b.table))
      || a.seq - b.seq);
  }

  private becomesOfficial(line: Queued): boolean {
    let row = line.parent;
    let top = row;
    while (row) {
      top = row;
      row = this.db.parentOf(row);
    }
    if (!top) {
      return false;
    }
    const [table, key] = split(top);
    return this.db.get(table, key)?.is_final === 1 && !this.db.known(table, key)?.official;
  }

  private async pushOne({ seq, table, key }: Queued): Promise<boolean> {
    if (this.db.queueLine(table, key)?.seq !== seq) {
      return false; // given up or changed again meanwhile: a newer line replaces it
    }
    // What is sent is the row as it is now, not as it was when the line was written.
    const local = this.readLocal(table, key);
    const known = this.db.known(table, key);
    const baseRev = known?.rev ?? 0;
    if (local.deleted && baseRev === 0) {
      // Added and removed before it was ever sent: nothing to tell. If an earlier attempt did
      // arrive and only its answer was lost, the server's copy comes back instead.
      const server = await this.serverCopy(table, key);
      if (!server || server.deleted) {
        this.db.unqueue(table, key, seq);
        return false;
      }
      await this.takeServerCopy(server, table, key);
      this.tell(`Removing ${describe(table)} did not go through: it had already been saved for `
        + 'everyone, so it is shown again. Remove it once more if it should go.');
      return false;
    }
    if (known && known.level < 2) {
      // This device only has the public copy, so sending it would erase the rest.
      await this.takeServerCopy(await this.serverCopy(table, key), table, key);
      this.tell(`Your change to ${describe(table)} could not be saved on this device. The latest `
        + 'version is now shown.');
      return false;
    }
    try {
      this.confirm(local, seq, await this.remote.push(local, baseRev));
      return true;
    } catch (error) {
      if (error instanceof Conflict) {
        if (sameContent(local, error.current)) {
          // An earlier attempt got through and only its answer was lost.
          this.confirm(local, seq, error.current.rev);
          return true;
        }
        await this.dropDependents(table, key);
        await this.takeServerCopy(error.current, table, key);
        this.tell(`Your change to ${describe(table)} was not saved because someone else changed `
          + 'it first. The latest version is now shown.');
        return false;
      }
      if (error instanceof Refused) {
        await this.beforeGivingUp();
        await this.dropDependents(table, key);
        await this.takeServerCopy(await this.serverCopy(table, key), table, key);
        this.tell(`Your change to ${describe(table)} was not saved: your account is not allowed to `
          + 'make it. The latest version is now shown.');
        return false;
      }
      throw error;
    }
  }

  private confirm(sent: Change, seq: number, rev: number): void {
    this.db.transaction(() => {
      this.db.setKnown(sent.table, sent.key, knownFrom({ ...sent, rev }));
      this.db.unqueue(sent.table, sent.key, seq);
    });
  }

  /**
   * Gives up the unsent rows that belong to a row whose change was not accepted: a score that
   * lost must not leave its history line, sets or goals behind, and a goal that was removed
   * with it comes back.
   */
  private async dropDependents(table: TableName, key: string): Promise<void> {
    for (const line of this.db.queued()) {
      if (this.db.parentOf(`${line.table}:${line.key}`) === `${table}:${key}`) {
        await this.dropDependents(line.table, line.key);
        await this.takeServerCopy(await this.serverCopy(line.table, line.key), line.table, line.key);
      }
    }
  }

  /** The server's copy, or null when there is none or this account may not see it. */
  private async serverCopy(table: TableName, key: string): Promise<Change | null> {
    try {
      return await this.remote.get(table, key);
    } catch (error) {
      if (error instanceof Refused) {
        return null;
      }
      throw error;
    }
  }

  /** Gives up a local change: the row becomes what the server has, or disappears. */
  private async takeServerCopy(server: Change | null, table: TableName, key: string): Promise<void> {
    if (server && !server.deleted) {
      await this.restoreParents(server);
    }
    try {
      this.db.transaction(() => {
        this.db.unqueue(table, key);
        if (server && !server.deleted) {
          this.write(server);
        } else {
          this.forget(table, key);
          this.write(server ?? change(table, key, null));
        }
      });
    } catch (error) {
      if (!(error instanceof ConstraintError)) {
        throw error;
      }
      // Never a reason to stop: the line goes, and the rest of the queue continues.
      this.db.unqueue(table, key);
      this.tell(`A change to ${describe(table)} clashes with a record on this device and is not `
        + 'shown here.');
    }
  }

  /** A set that comes back needs its match, also when that was removed here as well. */
  private async restoreParents(row: Change): Promise<void> {
    for (const { table, column } of SCHEMA[row.table].references) {
      const key = row.values[column];
      if (typeof key === 'string' && !this.db.get(table, key)) {
        const parent = await this.serverCopy(table, key);
        if (parent && !parent.deleted) {
          await this.takeServerCopy(parent, table, key);
          await this.dropDependents(table, key);
        }
      }
    }
  }

  /** A row that the server does not have goes, and with it new rows that depend on it. */
  private forget(table: TableName, key: string): void {
    for (const line of this.db.queued()) {
      const row = this.db.get(line.table, line.key);
      const depends = row && !this.db.known(line.table, line.key)
        && SCHEMA[line.table].references.some((r) => r.table === table && row[r.column] === key);
      if (depends) {
        this.forget(line.table, line.key);
        this.db.unqueue(line.table, line.key);
        this.write(change(line.table, line.key, null));
      }
    }
  }

  // ------------------------------------------------------------------ receiving

  /**
   * Writes what came from the server. "whole" means that every source was asked just now: a row
   * whose parent is missing even after asking twice will not get one any more.
   */
  private async applyBatches(batches: Batch[], whole: boolean): Promise<void> {
    for (const row of batches.flatMap((batch) => batch.changes)) {
      if (!this.isNews(row) || !this.db.queueLine(row.table, row.key)) {
        continue;
      }
      if (row.level === 2 && sameContent(this.readLocal(row.table, row.key), row)) {
        // The server already holds what is waiting here: it is confirmed, not overwritten.
        this.db.transaction(() => {
          this.db.setKnown(row.table, row.key, knownFrom(row));
          this.db.unqueue(row.table, row.key);
        });
      } else {
        // The server's version is newer than what the waiting change was based on.
        await this.dropDependents(row.table, row.key);
      }
    }
    this.db.transaction(() => {
      this.applyRows(batches, whole);
      this.remember(batches);
    });
  }

  private applyRows(batches: Batch[], whole: boolean): void {
    const sourceOf = new Map<Change, string>();
    this.early.forEach((waiting) => sourceOf.set(waiting.change, waiting.source));
    this.early.clear();
    for (const batch of batches) {
      batch.changes.forEach((row) => sourceOf.set(row, batch.source));
    }
    for (const row of inOrder([...sourceOf.keys()])) {
      if (!this.isNews(row)) {
        continue;
      }
      const name = `${row.table}:${row.key}`;
      try {
        this.db.transaction(() => {
          if (this.db.queueLine(row.table, row.key)) {
            this.db.unqueue(row.table, row.key);
            this.tell(`Your unsent change to ${describe(row.table)} was replaced by a newer version `
              + 'from another device.');
          }
          this.write(row);
        });
        this.asked.delete(name);
      } catch (error) {
        if (!(error instanceof ConstraintError)) {
          throw error;
        }
        if (error.missingParent && !this.asked.has(name)) {
          this.early.set(name, { source: sourceOf.get(row)!, change: row });
        } else {
          this.asked.delete(name);
          this.tell(clash(row.table));
        }
      }
    }
    if (whole) {
      this.early.forEach((_, name) => this.asked.add(name));
    }
  }

  /** Notes how far each source has been applied, but never past a row that still waits. */
  private remember(batches: Batch[]): void {
    for (const { source, upTo } of batches) {
      this.heard.set(source, Math.max(upTo, this.heard.get(source) ?? 0, this.cursor(source)));
    }
    this.db.transaction(() => {
      for (const [source, upTo] of this.heard) {
        const waiting = [...this.early.values()].filter((e) => e.source === source)
          .map((e) => e.change.rev - 1);
        this.db.setNumber(`cursor:${source}`,
          Math.max(this.cursor(source), Math.min(upTo, ...waiting)));
      }
    });
  }

  private isNews(row: Change): boolean {
    const known = this.db.known(row.table, row.key);
    return !known || (row.level >= known.level
      && (row.rev > known.rev || (row.rev === known.rev && row.level > known.level)));
  }

  /** Writes one row (or removal) of the server without queuing it again. */
  private write(row: Change): void {
    this.db.withoutQueue(() => {
      if (row.deleted) {
        this.db.delete(row.table, row.key);
      } else if (!this.db.update(row.table, row.key, row.values)) {
        this.db.insert(row.table, row.values);
      }
      this.db.setKnown(row.table, row.key, row.rev === 0 ? undefined : knownFrom(row));
    });
    this.received.set(`${row.table}:${row.key}`, row.rev);
  }

  // ------------------------------------------------------------------ helpers

  /** The local row as it is sent, with the branch and sport the server's rules look at. */
  private readLocal(table: TableName, key: string): Change {
    const row = this.db.get(table, key);
    if (!row) {
      return change(table, key, null);
    }
    const branch = table === 'registrations' || table === 'users' ? row.branch_id : '';
    return change(table, key, row, {
      branch: typeof branch === 'string' ? branch : '', sport: this.sportOf(table, key),
    });
  }

  /** A set's sport is its fixture's, a fixture's is its category's, and so on. */
  private sportOf(table: TableName, key: string): string {
    const row = this.db.get(table, key);
    if (!row) {
      return '';
    }
    if (table === 'categories') {
      return String(row.sport_id);
    }
    if (table === 'registrations' || table === 'matches' || table === 'event_rounds') {
      return this.sportOf('categories', String(row.category_id));
    }
    const link = BELONGS_TO[table];
    return link ? this.sportOf(link.table, String(row[link.column])) : '';
  }

  private tell(text: string): void {
    if (!this.notices.includes(text)) {
      this.notices.push(text);
    }
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.line.then(work);
    this.line = result.catch(() => undefined);
    return result;
  }
}

const position = (table: TableName): number => TABLES.indexOf(table);

function split(row: string): [TableName, string] {
  const at = row.indexOf(':');
  return [row.slice(0, at) as TableName, row.slice(at + 1)];
}

/** Rows parents first, then removals children first. */
function inOrder(changes: Change[]): Change[] {
  return changes.sort((a, b) => Number(a.deleted) - Number(b.deleted)
    || (a.deleted ? position(b.table) - position(a.table) : position(a.table) - position(b.table))
    || a.rev - b.rev);
}

function knownFrom(row: Change): Known {
  const official = (row.table === 'matches' || row.table === 'event_rounds')
    && row.values.is_final === 1;
  return official ? { rev: row.rev, level: row.level, official } : { rev: row.rev, level: row.level };
}

const clash = (table: TableName): string => `A change to ${describe(table)} made on another device `
  + 'clashes with a record on this device and is not shown here.';

const NAMES: Record<TableName, string> = {
  branches: 'a branch',
  users: 'an account',
  sports: 'a sport',
  coach_sports: "a coach's sports",
  categories: 'a category',
  registrations: 'a registration',
  matches: 'a match',
  match_periods: 'a set or period of a match',
  match_events: 'a match event',
  score_audit: 'a score history entry',
  event_rounds: 'a heat or final',
  event_entries: "an entrant's result",
  event_attempts: 'an attempt',
  event_audit: 'an event history entry',
  settings: 'a setting',
  admin_audit: 'the administrative log',
};

/** What a row is, in the words of the app. */
function describe(table: TableName): string {
  return NAMES[table];
}
