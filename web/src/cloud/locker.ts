import type { Step } from '../data/journal';
import type { LocalDb } from '../data/localDb';

/**
 * Changes that could not be sent before a logout. They must not get lost, and the next person on
 * this phone must not find them: so they are locked with a key made from the password. The key
 * is made at login and removed at logout; only the same password makes it again.
 */

interface Key {
  key: CryptoKey;
  salt: Uint8Array<ArrayBuffer>;
}

interface Box {
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

const KEY = 'key';
const ROUNDS = 600_000;
const prefix = (uid: string) => `box:${uid}:`;
const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes));

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2',
    false, ['deriveKey']);
  // Not extractable: even this app cannot read the key itself.
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, secret,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** At login, and after the password was changed here. Returns how to keep it. */
export async function makeKey(db: LocalDb, password: string): Promise<() => void> {
  const salt = random(16);
  const key = await keyFrom(password, salt);
  return () => db.setKept(KEY, { key, salt } satisfies Key);
}

export const dropKey = (db: LocalDb): void => db.setKept(KEY, undefined);

/** Encrypts what is waiting. Returns how to put it away, to be called in a transaction. */
export async function lock(db: LocalDb, uid: string): Promise<() => void> {
  const held = db.kept(KEY) as Key | undefined;
  if (!held) {
    throw new Error('There is no key for the changes that are waiting.');
  }
  const [iv, last] = [random(12), db.number('seq')];
  const text = new TextEncoder().encode(JSON.stringify(db.waiting()));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, held.key, text);
  return () => {
    if (db.number('seq') !== last) {
      throw new Error('Something was saved while the changes were being locked.');
    }
    const number = db.number('boxes') + 1;
    db.setNumber('boxes', number);
    db.setKept(prefix(uid) + number, { salt: held.salt, iv, data } satisfies Box);
  };
}

const boxes = (db: LocalDb, uid: string): string[] =>
  db.keptNames().filter((name) => name.startsWith(prefix(uid)));

export const hasLocked = (db: LocalDb, uid: string): boolean => boxes(db, uid).length > 0;

/**
 * Puts the locked changes back in the queue. A box that was locked with another password stays
 * as it is. "lost" counts changes that are not possible any more.
 */
export async function unlock(db: LocalDb, uid: string, password: string):
Promise<{ back: number; lost: number }> {
  const total = { back: 0, lost: 0 };
  for (const name of boxes(db, uid)) {
    const { salt, iv, data } = db.kept(name) as Box;
    let text: ArrayBuffer;
    try {
      text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), data);
    } catch {
      continue;
    }
    const { back, lost } = db.transaction(() => {
      db.setKept(name, undefined);
      return db.putBack(JSON.parse(new TextDecoder().decode(text)) as Step[][]);
    });
    total.back += back;
    total.lost += lost;
  }
  return total;
}
