/**
 * Two tabs with the same local database would overwrite each other's work. So one tab works,
 * and another one can take over: the first then finishes storing and lets go.
 */
const LOCK = 'flavium-arena';
/** How long a tab that is asked to let go may take. A frozen one does not answer at all. */
const PATIENCE = 4000;

export interface Turn {
  /** Resolves when another tab takes over. */
  taken: Promise<void>;
  /** Lets the other tab have it, after everything is stored. */
  letGo: () => void;
}

/** This tab's turn, or null when another tab is working and "insist" is false. */
export function takeTurn(insist: boolean): Promise<Turn | null> {
  const channel = new BroadcastChannel(LOCK);
  return new Promise((resolve, reject) => {
    const hold = (lock: Lock | null): Promise<void> | undefined => {
      if (!lock) {
        channel.close();
        resolve(null);
        return undefined;
      }
      return new Promise((letGo) => {
        const taken = new Promise<void>((lost) => {
          channel.onmessage = () => lost();
          stolen = lost;
        });
        resolve({ taken, letGo: () => { channel.close(); letGo(); } });
      });
    };
    let stolen = () => {};
    const ask = (options: LockOptions) => navigator.locks.request(LOCK, options, hold);
    const failed = (error: unknown) => {
      // After a turn was granted this means that another tab took it by force.
      stolen();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    if (!insist) {
      ask({ ifAvailable: true }).catch(failed);
      return;
    }
    channel.postMessage('let go');
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), PATIENCE);
    navigator.locks.request(LOCK, { signal: waiting.signal }, (lock) => {
      clearTimeout(timer);
      return hold(lock);
    }).catch((error: unknown) => {
      if (waiting.signal.aborted) {
        ask({ steal: true }).catch(failed);
      } else {
        failed(error);
      }
    });
  });
}
