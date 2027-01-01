import { Disk, NotMyTurn, type Parts } from './disk';
import { Journal, type SmallStorage, type Step } from './journal';
import {
  BELONGS_TO, foldCase, isTable, keyOf, NEVER_STORED, SCHEMA, TABLES, type Row, type TableName,
  type Value,
} from './schema';

/** A row that the rules of the database do not allow, such as a second sport of one name. */
export class ConstraintError extends Error {
  constructor(message: string,
    /** The row that is referred to does not exist here (yet). */
    readonly missingParent: boolean = false) {
    super(message);
  }
}

/** Something the person has to wait for; the message can be shown as it is. */
export class NotYetError extends Error {}

/** One line of the queue: a row that the server has not confirmed yet. */
export interface Queued {
  /** Grows with each change, so a row that changed again has a new number. */
  seq: number;
  table: TableName;
  key: string;
  deleted: boolean;
  /** For a removed set, goal and so on: the row it belonged to, as "table:key". */
  parent?: string;
}

/** What is known about the server's version of a row. */
export interface Known {
  rev: number;
  /** See sync/change.ts: 0 reduced for visitors, 1 public copy, 2 complete. */
  level: 0 | 1 | 2;
  /** The server holds this fixture or event as an official result. */
  official?: true;
}

const CAPTURE = 'capture';
/** The number of the newest note of the journal that is included in what is stored. */
const NOTED = 'noted';
const ELSEWHERE = 'Flavium Arena is open in another tab. Continue there.';
const NO_SPACE = 'This device has no space left, so the change was not made. Free some space and '
  + 'try again.';

const id = (table: string, key: string): string => `${table}:${key}`;

/**
 * The local database: what every screen reads and writes, with or without a connection.
 *
 * All rows are held in memory, so reading is immediate; IndexedDB keeps them between runs.
 * A change is checked against the same rules as on Android (references, unique names,
 * allowed values) and happens completely or not at all. While the device is connected,
 * every change is also put in a queue for the server. That happens here, in one place, so no
 * screen can forget it.
 */
export class LocalDb {
  private readonly tables = new Map<TableName, Map<string, Row>>();
  /** For each unique rule of each table: the combination of values, and who has it. */
  private readonly taken = new Map<TableName, Map<string, string>[]>();
  private readonly outbox = new Map<string, Queued>();
  private readonly revs = new Map<TableName, Map<string, Known>>();
  private readonly state = new Map<string, number>();
  /** What belongs to this device and not to the festival: see cloud/locker.ts. */
  private readonly device = new Map<string, unknown>();

  /** How to undo the steps of the running transaction, oldest first. */
  private undo: (() => void)[] | null = null;
  /** The parts that changed since they were last handed to the disk. */
  private touched = new Set<string>();
  private unsaved: Parts = new Map();
  private journal: Journal | null = null;
  /** The rows that the person changed in the running transaction, as "table:key". */
  private own = new Set<string>();
  private capturing = true;
  private disk: Disk | null = null;
  private saving: Promise<void> = Promise.resolve();
  private closed = false;
  private changeCount = 0;
  private readonly listeners = new Set<() => void>();
  private failure: string | null = null;

  /** An empty database in memory only (used by tests). See open() for the real one. */
  constructor() {
    for (const table of TABLES) {
      this.tables.set(table, new Map());
      this.revs.set(table, new Map());
      this.taken.set(table, SCHEMA[table].unique.map(() => new Map()));
    }
  }

  /**
   * The database of this device. Carries out again what the person changed just before the app
   * was closed. Another tab that still has it open cannot change or store anything from now on.
   */
  static async open(name: string, storage: SmallStorage | undefined = globalThis.localStorage,
  ): Promise<LocalDb> {
    const turn = `${Date.now()}-${Math.random()}`;
    const disk = await Disk.open(name, turn);
    const journal = storage ? new Journal(name, storage, turn) : null;
    journal?.take();
    const db = new LocalDb();
    for (const [part, entries] of await disk.load()) {
      const [kind, table = ''] = part.split(':');
      for (const [key, value] of entries) {
        if (kind === 'outbox') {
          db.outbox.set(key, value as Queued);
        } else if (kind === 'state') {
          db.state.set(key, value as number);
        } else if (kind === 'kept') {
          db.device.set(key, value);
        } else if (isTable(table) && kind === 'revs') {
          db.revs.get(table)!.set(key, value as Known);
        } else if (isTable(table)) {
          db.place(table, key, value as Row);
        }
      }
    }
    db.disk = disk;
    db.journal = journal;
    db.repeat();
    return db;
  }

  // ------------------------------------------------------------------ reading

  get(table: TableName, key: string): Row | undefined {
    return this.rowsOf(table).get(key);
  }

  all(table: TableName): Row[] {
    return [...this.rowsOf(table).values()];
  }

  where(table: TableName, test: (row: Row) => boolean): Row[] {
    return this.all(table).filter(test);
  }

  count(table: TableName): number {
    return this.rowsOf(table).size;
  }

  // ------------------------------------------------------------------ writing

  /** Everything inside happens together; if it throws, nothing of it happened. */
  transaction<T>(work: () => T): T {
    if (this.closed) {
      throw new NotYetError(ELSEWHERE);
    }
    if (this.failure) {
      throw new NotYetError(this.failure);
    }
    const outer = this.undo;
    const steps = outer ?? [];
    const start = steps.length;
    this.undo = steps;
    try {
      const result = work();
      if (!outer) {
        this.note();
        this.undo = null;
        this.own.clear();
        this.store();
      }
      return result;
    } catch (error) {
      while (steps.length > start) {
        steps.pop()!();
      }
      if (!outer) {
        this.undo = null;
        this.touched.clear();
        this.own.clear();
      }
      throw error;
    }
  }

  insert(table: TableName, values: Row): void {
    const row: Record<string, Value> = {};
    for (const [name, column] of Object.entries(SCHEMA[table].columns)) {
      if (column.default !== undefined) {
        row[name] = column.default;
      }
    }
    Object.assign(row, values);
    const key = keyOf(table, row);
    this.transaction(() => {
      if (this.get(table, key)) {
        throw new ConstraintError(`${table} already has the row ${key}`);
      }
      this.check(table, key, row);
      this.place(table, key, row);
      this.queue(table, key, false);
    });
  }

  /** Changes the given columns of a row. False when there is no such row. */
  update(table: TableName, key: string, values: Row): boolean {
    const before = this.get(table, key);
    if (!before) {
      return false;
    }
    const row = { ...before, ...values };
    this.transaction(() => {
      if (keyOf(table, row) !== key) {
        throw new ConstraintError(`The key of a row in ${table} cannot change`);
      }
      this.check(table, key, row);
      if (this.recording() && row.is_final === 1 && before.is_final === 0
          && this.known(table, key)?.official && this.hasQueuedRemovalUnder(id(table, key))) {
        throw new NotYetError(WAIT_FOR_REOPENING);
      }
      this.place(table, key, row);
      this.queue(table, key, false);
    });
    return true;
  }

  /** Removes a row and the rows that belong to it. False when there is no such row. */
  delete(table: TableName, key: string): boolean {
    const row = this.get(table, key);
    if (!row) {
      return false;
    }
    this.transaction(() => {
      if (this.recording() && this.known(table, key)?.official) {
        // The server still has this as an official result, which must be reopened first. If
        // only the removal were sent, the reopening before it would never be seen.
        throw new NotYetError(WAIT_FOR_REOPENING);
      }
      for (const child of TABLES) {
        for (const reference of SCHEMA[child].references) {
          if (reference.table !== table) {
            continue;
          }
          for (const [childKey, childRow] of [...this.rowsOf(child)]) {
            if (childRow[reference.column] !== key) {
              continue;
            }
            if (!reference.cascade) {
              throw new ConstraintError(`${child} still uses this row of ${table}`);
            }
            this.delete(child, childKey);
          }
        }
      }
      this.place(table, key, undefined);
      const link = BELONGS_TO[table];
      this.queue(table, key, true, link && id(link.table, String(row[link.column])));
    });
    return true;
  }

  /** Empties every shared table and everything known about the server's rows. */
  clear(): void {
    this.transaction(() => {
      for (const table of TABLES) {
        for (const key of [...this.rowsOf(table).keys()]) {
          this.place(table, key, undefined);
        }
      }
      for (const key of [...this.outbox.keys()]) {
        this.put('outbox', this.outbox, key, undefined);
      }
      this.revs.forEach((revs, table) => {
        for (const key of [...revs.keys()]) {
          this.put(`revs:${table}`, revs, key, undefined);
        }
      });
    });
  }

  // ------------------------------------------------------------------ the queue

  /** Runs without queuing: for what comes from the server. */
  withoutQueue<T>(work: () => T): T {
    const before = this.capturing;
    this.capturing = false;
    try {
      return work();
    } finally {
      this.capturing = before;
    }
  }

  queued(): Queued[] {
    return [...this.outbox.values()];
  }

  queueLine(table: TableName, key: string): Queued | undefined {
    return this.outbox.get(id(table, key));
  }

  pendingCount(): number {
    return this.outbox.size;
  }

  /** Takes a line off the queue. With seq: only if the row has not changed again since. */
  unqueue(table: TableName, key: string, seq?: number): void {
    const line = this.queueLine(table, key);
    if (line && (seq === undefined || line.seq === seq)) {
      this.transaction(() => this.put('outbox', this.outbox, id(table, key), undefined));
    }
  }

  known(table: TableName, key: string): Known | undefined {
    return this.revs.get(table)!.get(key);
  }

  setKnown(table: TableName, key: string, known: Known | undefined): void {
    this.transaction(() => this.put(`revs:${table}`, this.revs.get(table)!, key, known));
  }

  /** What is waiting to be sent, each row with what the server had of it. Parents come first. */
  waiting(): Step[][] {
    const order = (line: Queued) => (line.deleted ? 2 * TABLES.length - TABLES.indexOf(line.table)
      : TABLES.indexOf(line.table));
    return this.queued().sort((a, b) => order(a) - order(b))
      .map((line) => this.stepsOf(id(line.table, line.key)));
  }

  /**
   * Puts such rows back in the queue, as changes of the version they were made on: when the
   * server has a newer one meanwhile, that is noticed as always. "lost" counts those that are not
   * possible any more, for example a team in a category that is gone.
   */
  putBack(rows: Step[][]): { back: number; lost: number } {
    const result = { back: 0, lost: 0 };
    for (const [[, key, row], [, , known], [name, , line]] of rows as [Step, Step, Step][]) {
      const { table, ...rest } = line as Queued;
      try {
        this.transaction(() => {
          this.withoutQueue(() => {
            if (!row) {
              this.delete(table, key);
            } else if (!this.update(table, key, row as Row)) {
              this.insert(table, row as Row);
            }
          });
          this.setKnown(table, key, (known as Known | null) ?? undefined);
          const seq = this.number('seq') + 1;
          this.setNumber('seq', seq);
          this.put(name, this.outbox, id(table, key), { ...rest, table, seq });
        });
        result.back++;
      } catch (error) {
        if (!(error instanceof ConstraintError)) {
          throw error;
        }
        result.lost++;
      }
    }
    return result;
  }

  kept(name: string): unknown {
    return this.device.get(name);
  }

  keptNames(): string[] {
    return [...this.device.keys()];
  }

  setKept(name: string, value: unknown): void {
    this.transaction(() => this.put('kept', this.device, name, value));
  }

  number(name: string): number {
    return this.state.get(name) ?? 0;
  }

  numbers(): string[] {
    return [...this.state.keys()];
  }

  setNumber(name: string, value: number | undefined): void {
    if (this.state.get(name) !== value) {
      this.transaction(() => this.put('state', this.state, name, value));
    }
  }

  isCapturing(): boolean {
    return this.number(CAPTURE) === 1;
  }

  setCapturing(on: boolean): void {
    this.setNumber(CAPTURE, on ? 1 : 0);
  }

  // ------------------------------------------------------------------ for the screens

  /** Called after each finished change. Returns how to stop. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** A number that is different after each change. */
  version = (): number => this.changeCount;

  /**
   * Resolves when everything changed so far is on the device; rejects if that failed. A form
   * waits for this before it says that something is saved.
   */
  async saved(): Promise<void> {
    await this.saving;
    if (this.failure) {
      throw new NotYetError(this.failure);
    }
  }

  /** Why nothing can be stored any more, or null. */
  problem(): string | null {
    return this.failure;
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.saving;
    this.disk?.close();
  }

  // ------------------------------------------------------------------ inside

  private rowsOf(table: TableName): Map<string, Row> {
    return this.tables.get(table)!;
  }

  private recording(): boolean {
    return this.capturing && this.isCapturing();
  }

  private queue(table: TableName, key: string, deleted: boolean, parent?: string): void {
    if (!this.recording()) {
      return;
    }
    this.own.add(id(table, key));
    const seq = this.number('seq') + 1;
    this.setNumber('seq', seq);
    const line: Queued = parent ? { seq, table, key, deleted, parent } : { seq, table, key, deleted };
    this.put('outbox', this.outbox, id(table, key), line);
  }

  private hasQueuedRemovalUnder(parent: string): boolean {
    return this.queued().some((line) => line.deleted && line.parent !== undefined
      && (line.parent === parent || this.parentOf(line.parent) === parent));
  }

  /** The row that the row "table:key" belongs to, also when it is already removed. */
  parentOf(row: string): string | undefined {
    const split = row.indexOf(':');
    const table = row.slice(0, split) as TableName;
    const link = BELONGS_TO[table];
    if (!link) {
      return undefined;
    }
    const here = this.get(table, row.slice(split + 1));
    return here ? id(link.table, String(here[link.column])) : this.outbox.get(row)?.parent;
  }

  /** Puts a row (or its absence) in place and remembers how to take it back. */
  private place(table: TableName, key: string, row: Row | undefined): void {
    const before = this.rowsOf(table).get(key);
    this.swap(table, key, before, row);
    if (this.undo) {
      this.undo.push(() => {
        this.swap(table, key, row, before);
      });
      this.touched.add(`rows:${table}`);
    }
  }

  private swap(table: TableName, key: string, from: Row | undefined, to: Row | undefined): void {
    const taken = this.taken.get(table)!;
    SCHEMA[table].unique.forEach((rule, i) => {
      const old = from && combination(rule, from);
      const now = to && combination(rule, to);
      if (old && taken[i]!.get(old) === key) {
        taken[i]!.delete(old);
      }
      if (now) {
        taken[i]!.set(now, key);
      }
    });
    if (to) {
      this.rowsOf(table).set(key, to);
    } else {
      this.rowsOf(table).delete(key);
    }
  }

  private put<T>(part: string, map: Map<string, T>, key: string,
    value: T | undefined): void {
    const before = map.get(key);
    const set = (v: T | undefined) => (v === undefined ? map.delete(key) : map.set(key, v));
    set(value);
    this.undo?.push(() => set(before));
    this.touched.add(part);
  }

  private check(table: TableName, key: string, row: Row): void {
    const rules = SCHEMA[table];
    for (const name of NEVER_STORED) {
      if (name in row) {
        throw new ConstraintError(`${table} must not contain ${name}`);
      }
    }
    for (const [name, column] of Object.entries(rules.columns)) {
      const value = row[name];
      if (value === null || value === undefined) {
        if (!column.nullable || value === undefined) {
          throw new ConstraintError(`${table}.${name} is missing`);
        }
      } else if (column.type === 'text' ? typeof value !== 'string' : !Number.isSafeInteger(value)) {
        throw new ConstraintError(`${table}.${name} has the wrong kind of value`);
      } else if (column.oneOf && !column.oneOf.includes(value as string)) {
        throw new ConstraintError(`${table}.${name} cannot be ${value}`);
      }
    }
    if (rules.check && !rules.check(row)) {
      throw new ConstraintError(`This row of ${table} is not possible`);
    }
    rules.unique.forEach((rule, i) => {
      const wanted = combination(rule, row);
      const holder = wanted && this.taken.get(table)![i]!.get(wanted);
      if (holder !== undefined && holder !== null && holder !== key) {
        throw new ConstraintError(`${table} already has this ${rule.columns.join(' and ')}`);
      }
    });
    for (const reference of rules.references) {
      const parent = row[reference.column];
      if (parent !== null && !this.get(reference.table, String(parent))) {
        throw new ConstraintError(
          `${table}.${reference.column} refers to a row that is not here`, true);
      }
    }
  }

  /**
   * Notes the person's own changes before anything else can happen. With it goes what the
   * server had of each row, so that the change is still sent as a change of that version.
   */
  private note(): void {
    if (this.own.size === 0 || !this.journal) {
      return;
    }
    if (!this.journal.isMine()) {
      throw new NotYetError(ELSEWHERE);
    }
    const n = this.number(NOTED) + 1;
    this.put('state', this.state, NOTED, n);
    const steps: Step[] = ['seq', CAPTURE, 'link'].map((name) => ['state', name, this.state.get(name)]);
    this.own.forEach((row) => steps.push(...this.stepsOf(row)));
    try {
      this.journal.add({ n, steps });
    } catch {
      throw new NotYetError(NO_SPACE);
    }
  }

  /** One row, the server's version it is based on, and its line in the queue. */
  private stepsOf(row: string): Step[] {
    const at = row.indexOf(':');
    const [table, key] = [row.slice(0, at) as TableName, row.slice(at + 1)];
    return [[`rows:${table}`, key, this.get(table, key)],
      [`revs:${table}`, key, this.known(table, key)], ['outbox', row, this.outbox.get(row)]];
  }

  /** Carries out what was noted but not stored before the app was closed. */
  private repeat(): void {
    const done = this.number(NOTED);
    this.journal?.crossOut(done);
    const notes = this.journal?.open() ?? [];
    for (const { n, steps } of notes) {
      for (const [part, key, value] of steps) {
        const [kind, table] = part.split(':') as [string, TableName];
        // JSON has no "undefined": a removed entry comes back as null.
        if (kind === 'rows') {
          this.place(table, key, (value as Row | null) ?? undefined);
        } else if (value === undefined || value === null) {
          this.part(part).delete(key);
        } else {
          this.part(part).set(key, value);
        }
        this.touched.add(part);
      }
      this.state.set(NOTED, n);
    }
    this.store();
  }

  /** Hands the finished transaction to the disk and tells the screens. */
  private store(): void {
    if (this.touched.size === 0) {
      return;
    }
    this.changeCount++;
    const disk = this.disk;
    if (disk) {
      // The parts as they are now, at the end of a transaction. While an earlier write is still
      // running, several changes are collected and then stored together.
      for (const part of this.touched) {
        this.unsaved.set(part, [...this.part(part)]);
      }
      this.saving = this.saving.then(() => {
        const parts = this.unsaved;
        const noted = this.number(NOTED);
        this.unsaved = new Map();
        return parts.size === 0 || this.failure ? undefined
          : disk.write(parts).then(() => this.journal?.crossOut(noted));
      }).catch((error: unknown) => {
        this.failure = error instanceof NotMyTurn ? ELSEWHERE : 'This device could not store the last change. Free some space, then '
          + 'close the app and open it again.';
        this.tell();
      });
    }
    this.touched.clear();
    this.tell();
  }

  private part(name: string): Map<string, unknown> {
    const [kind, table] = name.split(':') as [string, TableName];
    return kind === 'outbox' ? this.outbox : kind === 'state' ? this.state
      : kind === 'kept' ? this.device
      : kind === 'revs' ? this.revs.get(table)! : this.rowsOf(table);
  }

  private tell(): void {
    this.listeners.forEach((listener) => listener());
  }
}

const WAIT_FOR_REOPENING = 'This result was official. That it has been reopened has not reached '
  + 'the server yet. Try again when you are online.';

/** The values of a unique rule as one text, or null when the rule does not apply. */
function combination(rule: (typeof SCHEMA)[TableName]['unique'][number], row: Row): string | null {
  if (rule.when && !rule.when(row)) {
    return null;
  }
  const values: Value[] = [];
  for (const column of rule.columns) {
    const value = row[column];
    if (value === null || value === undefined) {
      return null; // as in SQLite, rows without a value never clash
    }
    values.push(rule.noCase?.includes(column) ? foldCase(String(value)) : value);
  }
  return JSON.stringify(values);
}
