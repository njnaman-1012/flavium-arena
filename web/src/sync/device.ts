import type { LocalDb } from '../data/localDb';

/**
 * The number that identifies this installation, chosen at random the first time. Android uses
 * up to 62 bits; a browser can hold only 53 exactly, so it stays below that.
 */
export function deviceId(db: LocalDb): number {
  let id = db.number('device');
  if (id === 0) {
    const random = crypto.getRandomValues(new Uint32Array(2));
    id = (random[0]! & 0x1fffff) * 2 ** 32 + random[1]! || 1;
    db.setNumber('device', id);
  }
  return id;
}
