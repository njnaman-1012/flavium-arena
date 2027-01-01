import type { LocalDb } from '../data/localDb';
import { foldCase, type Row } from '../data/schema';
import { Problem, type Viewer } from '../model/access';
import { festivalOf } from '../model/festival';

// What the modules of this folder share. They are the stores of the Android app (data/*Store.java):
// each function checks who is asking and whether the values are possible, in the same order and
// with the same words, and then changes the local database. Who is asking is always looked up
// again, never taken from the screen.

export type By = string | null;

export const actor = (db: LocalDb, by: By): Viewer => festivalOf(db).account(by) ?? null;

export const newId = (): string => crypto.randomUUID();

/** Equal as Android's database compares names: A to Z without upper and lower case. */
export const same = (a: unknown, b: string): boolean => foldCase(String(a)) === foldCase(b);

/** One line in the administrative log, in the person's own name. Never with a password. */
export function audit(db: LocalDb, by: By, action: string, detail: string): void {
  const values: Row = {
    id: newId(), actor_id: by, actor_name: actor(db, by)?.name ?? '', changed_at: Date.now(),
    action, detail,
  };
  db.insert('admin_audit', values);
}

export function found<T>(item: T | undefined, what: string): T {
  if (item === undefined) {
    throw new Problem(`${what} no longer exists.`);
  }
  return item;
}

/** 2027-01-15, a day that exists. */
export function isDate(text: string): boolean {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  return day !== null && !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

export const isTime = (text: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);

/** Today, in the time of the phone. */
export function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
