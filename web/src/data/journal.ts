/**
 * The safety net for the person's own changes.
 *
 * IndexedDB stores in the background: when the app is closed in that moment, the write never
 * happened. localStorage stores before the next line of code runs. So every change of the
 * person is noted here first, as part of making it, and crossed out once IndexedDB has it.
 * What is still noted when the app starts is carried out again.
 *
 * Only the person's own changes are noted. What came from the server can be asked for again.
 */

/** One entry of one part of the database; without a value it was removed. */
export type Step = [part: string, key: string, value?: unknown];

export interface Note {
  n: number;
  steps: Step[];
}

/**
 * Larger than this is not noted (localStorage holds about 5 MB): only an import can be. It has
 * to wait for LocalDb.saved() before it says that it is done, and is stored all or nothing.
 */
const LARGEST = 1_000_000;

export type SmallStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export class Journal {
  private readonly prefix: string;
  private readonly holder: string;

  constructor(name: string, private readonly storage: SmallStorage, private readonly turn: string) {
    this.prefix = `${name}:note:`;
    this.holder = `${name}:turn`;
  }

  /** From now on only this tab notes changes. */
  take(): void {
    this.storage.setItem(this.holder, this.turn);
  }

  /** False when another tab works with the data now. */
  isMine(): boolean {
    return this.storage.getItem(this.holder) === this.turn;
  }

  /** Throws when there is no space: then the change must not happen. */
  add(note: Note): void {
    const text = JSON.stringify(note.steps);
    if (text.length <= LARGEST) {
      this.storage.setItem(this.prefix + note.n, text);
    }
  }

  /** What was noted and not crossed out, oldest first. */
  open(): Note[] {
    return this.numbers().map((n) => ({
      n, steps: JSON.parse(this.storage.getItem(this.prefix + n)!) as Step[],
    }));
  }

  crossOut(upTo: number): void {
    this.numbers().filter((n) => n <= upTo)
      .forEach((n) => this.storage.removeItem(this.prefix + n));
  }

  private numbers(): number[] {
    return Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i) ?? '')
      .filter((key) => key.startsWith(this.prefix))
      .map((key) => Number(key.slice(this.prefix.length)))
      .sort((a, b) => a - b);
  }
}
