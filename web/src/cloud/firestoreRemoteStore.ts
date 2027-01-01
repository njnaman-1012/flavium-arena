import {
  collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, orderBy, query, runTransaction,
  where, type DocumentData, type Firestore, type Query, type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { isTable, type TableName } from '../data/schema';
import { change, readValues, type Change } from '../sync/change';
import { isPrivate, isSplit, publicCopy } from '../sync/publicView';
import { Conflict, Refused, Unavailable, type Batch, type RemoteStore } from '../sync/remoteStore';
import { visitorView } from '../sync/visitorView';

/** Who is signed in, as far as it decides what may be read. */
export interface Scope {
  uid: string;
  /** null: signed in, but not (or no longer) an organiser. */
  role: string | null;
  branchId: string | null;
  sportIds: readonly string[];
}

interface Source {
  name: string;
  query: (since: number) => Query;
  /** What a document of this source becomes here; null when nothing of it is kept. */
  read: (row: Change) => Change | null;
}

const TIMEOUT = 25_000;
/** How often a refused change is tried again before it counts as refused. */
const REFUSED_ATTEMPTS = 3;

/**
 * The server in Cloud Firestore, with the same documents, transactions and questions as
 * cloud/FirestoreRemoteStore.java. The security rules check every write; nothing here is
 * trusted by them.
 */
export class FirestoreRemoteStore implements RemoteStore {
  private readonly festival;
  private readonly pub;
  private readonly priv;
  private scope: Scope | null = null;

  constructor(private readonly db: Firestore, private readonly device: number) {
    this.festival = doc(db, 'festivals/main');
    this.pub = collection(this.festival, 'pub');
    this.priv = collection(this.festival, 'priv');
  }

  setScope(scope: Scope | null): void {
    this.scope = scope;
  }

  // ------------------------------------------------------------------ sending

  /**
   * Two devices writing at the same moment can make the rules refuse the second one, because
   * the counter has moved meanwhile. So a refusal is tried again after a short random pause: a
   * change that only collided goes through, a forbidden one is refused every time.
   */
  async push(row: Change, baseRev: number): Promise<number> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.pushOnce(row, baseRev);
      } catch (error) {
        if (!(error instanceof Refused) || attempt >= REFUSED_ATTEMPTS) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 150 * attempt + Math.random() * 250));
      }
    }
  }

  private async pushOnce(row: Change, baseRev: number): Promise<number> {
    const id = `${row.table}:${row.key}`;
    const isPublic = !isPrivate(row.table) && !isSplit(row.table);
    const primary = doc(isPublic ? this.pub : this.priv, id);
    const uid = this.scope?.uid ?? '';
    const outcome = await answer(runTransaction(this.db, async (transaction) => {
      const [festival, current] = [
        await transaction.get(this.festival), await transaction.get(primary)];
      if (!festival.exists()) {
        return 'no festival';
      }
      const stored = current.exists() ? toChange(current.data()) : null;
      if ((stored?.rev ?? 0) !== baseRev) {
        return stored ?? change(row.table, row.key, null);
      }
      const rev = Number(festival.data().rev) + 1;
      // A removal keeps the branch and sport the row had, so the rules still know whose it was.
      const next: Change = row.deleted && stored
        ? { ...row, rev, branch: stored.branch, sport: stored.sport } : { ...row, rev };
      transaction.update(this.festival, { rev, last: id, lastPriv: !isPublic });
      transaction.set(primary, this.toDocument(next, uid));
      if (isSplit(row.table)) {
        transaction.set(doc(this.pub, id), this.toDocument(publicCopy(next)!, uid));
      }
      return rev;
    }));
    if (outcome === 'no festival') {
      throw new Refused('There is no shared festival on the server yet.');
    }
    if (typeof outcome !== 'number') {
      throw new Conflict(outcome);
    }
    return outcome;
  }

  private toDocument(row: Change, uid: string): DocumentData {
    return {
      t: row.table, k: row.key, rev: row.rev, del: row.deleted, v: { ...row.values },
      br: row.branch, sp: row.sport, dev: this.device, by: uid,
    };
  }

  // ------------------------------------------------------------------ reading

  /**
   * Everyone reads the public rows; the private ones depend on the role, and the rules refuse
   * anything wider. A visitor's copy is smaller (see visitorView.ts), so it is a source of its
   * own: after a login the public rows are read again, complete.
   */
  private questions(): Source[] {
    const publicRows = (since: number) =>
      query(this.pub, where('rev', '>', since), orderBy('rev'));
    const scope = this.scope;
    if (!scope?.role) {
      return [{ name: 'visitor', query: publicRows, read: visitorView }];
    }
    const sources: Source[] = [{
      name: 'public', query: publicRows,
      read: (row) => (isSplit(row.table) ? { ...row, level: 1 } : row),
    }];
    const priv = (name: string, ...filters: ReturnType<typeof where>[]) => sources.push({
      name, query: (since) => query(this.priv, ...filters, where('rev', '>', since), orderBy('rev')),
      read: (row) => row,
    });
    if (scope.role === 'FACULTY') {
      priv('faculty');
    } else if (scope.role === 'CORE') {
      priv('core', where('t', 'in',
        ['registrations', 'users', 'score_audit', 'event_audit', 'coach_sports']));
    } else if (scope.role === 'ASOO_CORE') {
      priv('asoo', where('t', 'in',
        ['registrations', 'score_audit', 'event_audit', 'coach_sports']));
    } else if (scope.role === 'COACH') {
      priv('coach', where('t', 'in', ['coach_sports']));
      for (const sport of scope.sportIds) {
        priv(`sport:${sport}`, where('t', 'in', ['registrations', 'score_audit', 'event_audit']),
          where('sp', '==', sport));
      }
    } else if (scope.role === 'CAPTAIN' && scope.branchId) {
      priv(`branch:${scope.branchId}`, where('t', '==', 'registrations'),
        where('br', '==', scope.branchId));
    }
    return sources;
  }

  sources(): string[] {
    return this.questions().map((source) => source.name);
  }

  async changesSince(name: string, rev: number): Promise<Batch> {
    const source = this.questions().find((s) => s.name === name);
    if (!source) {
      return { source: name, upTo: rev, changes: [] }; // the person changed meanwhile
    }
    return batch(source, (await ask(() => getDocsFromServer(source.query(rev)))).docs, rev);
  }

  async get(table: TableName, key: string): Promise<Change | null> {
    const read = async (from: typeof this.pub) => {
      const found = await ask(() => getDocFromServer(doc(from, `${table}:${key}`)));
      return found.exists() ? toChange(found.data()) : null;
    };
    if (!isSplit(table)) {
      return read(isPrivate(table) ? this.priv : this.pub);
    }
    try {
      return await read(this.priv);
    } catch (error) {
      if (!(error instanceof Refused)) {
        throw error;
      }
      const copy = await read(this.pub); // not for this account: then what everyone may see
      return copy && { ...copy, level: 1 };
    }
  }

  async ready(): Promise<boolean> {
    return (await ask(() => getDocFromServer(this.festival))).data()?.ready === true;
  }

  /**
   * Hears of changes while the app is open. Only what the server confirms is passed on; an
   * empty batch says that a source has caught up. Returns how to stop.
   */
  listen(since: (source: string) => number, heard: (batch: Batch) => void,
    failed: (message: string, refused: boolean) => void): () => void {
    const stops = this.questions().map((source) => {
      const from = since(source.name);
      // After an interruption the list of changes is relative to what was there before it, so
      // the next answer of the server is read whole.
      let whole = true;
      return onSnapshot(source.query(from), { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache) {
          whole = true;
          return;
        }
        const docs = whole ? snapshot.docs
          : snapshot.docChanges().filter((c) => c.type !== 'removed').map((c) => c.doc);
        whole = false;
        heard(batch(source, docs, from));
      }, (error) => failed(explain(error.code), error.code === 'permission-denied'));
    });
    return () => stops.forEach((stop) => stop());
  }
}

function batch(source: Source, docs: readonly QueryDocumentSnapshot[], since: number): Batch {
  let upTo = since;
  const changes: Change[] = [];
  for (const document of docs) {
    const data = document.data();
    upTo = Math.max(upTo, Number(data.rev) || 0);
    const row = toChange(data);
    const kept = row && source.read(row);
    if (kept) {
      changes.push(kept);
    }
  }
  return { source: source.name, upTo, changes };
}

/** A document as a change, or null for a table this version does not know. */
function toChange(data: DocumentData): Change | null {
  const table = String(data.t);
  if (!isTable(table)) {
    return null;
  }
  return change(table, String(data.k), data.del === true ? null : readValues(data.v), {
    rev: Number(data.rev) || 0, branch: String(data.br ?? ''), sport: String(data.sp ?? ''),
  });
}

/**
 * Reads, and tries again when the connection was interrupted for a moment: Firestore gives up at
 * the first failure, and it opens a new connection whenever somebody logs in.
 */
export async function ask<T>(read: () => Promise<T>): Promise<T> {
  for (const pause of [300, 700, 1500]) {
    try {
      return await answer(read());
    } catch (error) {
      if (!(error instanceof Unavailable) || !navigator.onLine) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return answer(read());
}

/**
 * Waits for Firestore, but not for ever and not without internet, and turns its failures into
 * the three known kinds. A logout waits for what is running, so it must not take long.
 */
export async function answer<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = () => {};
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Unavailable('The server did not answer in time.')), TIMEOUT);
    gone = () => reject(new Unavailable('No connection.'));
    if (navigator.onLine === false) {
      gone();
    }
    globalThis.addEventListener?.('offline', gone);
  });
  try {
    return await Promise.race([request, late]);
  } catch (error) {
    if (error instanceof Unavailable) {
      throw error;
    }
    const code = String((error as { code?: unknown }).code ?? '');
    if (code === 'permission-denied' || code === 'unauthenticated') {
      throw new Refused('The server does not allow this account to do that.');
    }
    throw new Unavailable(explain(code));
  } finally {
    clearTimeout(timer);
    globalThis.removeEventListener?.('offline', gone);
  }
}

function explain(code: string): string {
  switch (code) {
    case 'unavailable':
    case 'deadline-exceeded':
      return 'No connection to the server.';
    case 'permission-denied':
      return 'The server refused to show this data to this account.';
    case 'resource-exhausted':
      return 'The daily limit of the server is used up. Changes are kept and sent later.';
    default:
      return `The server reported a problem (${code || 'unknown'}).`;
  }
}
