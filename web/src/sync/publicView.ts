import type { Row, TableName } from '../data/schema';
import { change, type Change } from './change';

/**
 * What everyone may see of a row, as in sync/PublicView.java. The server cannot hide single
 * columns, so a registration or an account is stored there twice: complete for organisers, and
 * as this public copy.
 */

/** Tables that have no public copy at all. */
export function isPrivate(table: TableName): boolean {
  return table === 'score_audit' || table === 'event_audit' || table === 'admin_audit'
    || table === 'coach_sports';
}

/** Tables with a complete row and a public copy. */
export function isSplit(table: TableName): boolean {
  return table === 'registrations' || table === 'users';
}

export function publicCopy(complete: Change): Change | null {
  if (isPrivate(complete.table)) {
    return null;
  }
  if (!isSplit(complete.table)) {
    return { ...complete };
  }
  // A registration that is waiting or was rejected is nobody else's business.
  if (complete.deleted
      || (complete.table === 'registrations' && complete.values.status !== 'APPROVED')) {
    return change(complete.table, complete.key, null, { rev: complete.rev, level: 1 });
  }
  const hidden: Row = complete.table === 'registrations'
    ? { contact_phone: '' } : { email: `${complete.key}@hidden.invalid` };
  return { ...complete, values: { ...complete.values, ...hidden }, level: 1 };
}
