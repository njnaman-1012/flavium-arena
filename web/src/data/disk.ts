/**
 * The copy of the local database on the device, in the browser's IndexedDB. LocalDb keeps
 * everything in memory and hands over what changed; one call is one IndexedDB transaction, so
 * it is stored completely or not at all.
 *
 * A whole table is one entry. Safari takes much longer for a thousand small entries than for
 * one large one (measured: 45 seconds against 14 milliseconds for 3,000 rows).
 */

/** The name of an entry, such as "rows:matches", and the content of that map. */
export type Parts = Map<string, [string, unknown][]>;

const VERSION = 1;
const STORE = 'parts';

export class Disk {
  private constructor(private readonly name: string, private db: IDBDatabase) {}

  static async open(name: string): Promise<Disk> {
    return new Disk(name, await connect(name));
  }

  async load(): Promise<Parts> {
    const store = this.db.transaction(STORE, 'readonly').objectStore(STORE);
    const [keys, values] = await Promise.all([
      finished(store.getAllKeys()), finished(store.getAll())]);
    return new Map(keys.map((key, i) => [String(key), values[i] as [string, unknown][]]));
  }

  async write(parts: Parts): Promise<void> {
    try {
      await this.writeOnce(parts);
    } catch {
      // iOS can drop the connection to the database while the app is in the background.
      // The same write can be repeated safely, so try once more on a new connection.
      this.db.close();
      this.db = await connect(this.name);
      await this.writeOnce(parts);
    }
  }

  private writeOnce(parts: Parts): Promise<void> {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(STORE, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('Storing failed.'));
      parts.forEach((entries, name) => transaction.objectStore(STORE).put(entries, name));
    });
  }

  close(): void {
    this.db.close();
  }
}

function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);
    // A later version adds its steps here and keeps what is stored: never delete a store.
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The storage cannot be opened.'));
    request.onblocked = () => reject(new Error('The storage is in use by another tab.'));
  });
}

function finished<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Reading failed.'));
  });
}
