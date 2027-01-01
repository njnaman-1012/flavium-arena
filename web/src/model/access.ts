import type { Match, Registration } from './types';

// Who may do what: auth/AccessControl.java, rule for rule. The screens use it to decide what to
// offer and the manage/ modules to refuse. The server's rules check every change again.

/** In the order of the Android app. */
export const ROLES = ['FACULTY', 'CORE', 'COACH', 'ASOO_CORE', 'CAPTAIN'] as const;
export type Role = (typeof ROLES)[number];

const LABELS: Record<Role, string> = {
  FACULTY: 'Faculty', CORE: 'Core', COACH: 'Coach', ASOO_CORE: 'Asoo Core', CAPTAIN: 'Branch CR',
};

export const isRole = (role: string): role is Role => (ROLES as readonly string[]).includes(role);
export const roleLabel = (role: string): string => (isRole(role) ? LABELS[role] : 'Public visitor');

export interface Account {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  /** Only a Branch CR has a branch. */
  branchId: string | null;
  branchName: string;
  /** Only a Coach has sports. */
  sportIds: readonly string[];
  sportNames: string;
}

/** Nobody is logged in: a public visitor. */
export type Viewer = Account | null;

/** The switches of Faculty. */
export const SETTINGS = {
  coresFinalise: 'core_can_finalise', coresAppointCrs: 'core_can_appoint_captains',
} as const;

/** A change that is not made, with a text the person can act on. */
export class Problem extends Error {}

/** An account that is deactivated, or has an unknown role, counts as the public. */
export const roleOf = (who: Viewer): Role | null =>
  (who?.active && isRole(who.role) ? who.role : null);

export const isFaculty = (who: Viewer): boolean => roleOf(who) === 'FACULTY';
export const isAsooCore = (who: Viewer): boolean => roleOf(who) === 'ASOO_CORE';
export const isCoach = (who: Viewer): boolean => roleOf(who) === 'COACH';
export const isCr = (who: Viewer): boolean => roleOf(who) === 'CAPTAIN';
/** Faculty and Core. */
export const isAdmin = (who: Viewer): boolean => isFaculty(who) || roleOf(who) === 'CORE';
export const isStaff = (who: Viewer): boolean => isAdmin(who) || isAsooCore(who);

/**
 * Categories, registrations and fixtures of a sport: Faculty and Core everywhere, a Coach in
 * the sports that Faculty assigned to them.
 */
export const managesSport = (who: Viewer, sport: string): boolean =>
  isAdmin(who) || (isCoach(who) && who!.sportIds.includes(sport));

const isCrOf = (who: Viewer, branch: string | null): boolean =>
  isCr(who) && branch !== null && who!.branchId === branch;

export const mayRegister = (who: Viewer, sport: string, branch: string | null): boolean =>
  managesSport(who, sport) || isCrOf(who, branch);

/** A Branch CR may change or withdraw a registration of their branch until it is approved. */
export const mayEdit = (who: Viewer, r: Registration): boolean =>
  managesSport(who, r.category.sport.id) || (isCrOf(who, r.branchId) && !r.approved);

/** The logo is the one thing a Branch CR may still change after approval. */
export const maySetLogo = (who: Viewer, r: Registration): boolean =>
  managesSport(who, r.category.sport.id) || isCrOf(who, r.branchId);

/** Phone numbers, and registrations that are waiting or rejected. */
export const seesPrivate = (who: Viewer, sport: string | null, branch: string | null): boolean =>
  isStaff(who) || (sport !== null && managesSport(who, sport)) || isCrOf(who, branch);

/** Who scores a fixture, and who changed it last. */
export const seesHistory = (who: Viewer, sport: string): boolean =>
  isStaff(who) || managesSport(who, sport);

/** An Asoo Core scores only what is assigned to them, and only until it is final. */
export const mayScore = (who: Viewer, sport: string,
  match: Pick<Match, 'assignedTo' | 'isFinal'>): boolean => managesSport(who, sport)
    || (isAsooCore(who) && !match.isFinal && match.assignedTo === who!.id);

export const mayFinalise = (who: Viewer, sport: string, coresMay: boolean): boolean =>
  isFaculty(who) || (managesSport(who, sport) && (coresMay || isCoach(who)));

/**
 * Accounts: Faculty of every role. Core only Asoo Cores, and Branch CRs while Faculty allows it:
 * so a Core can make nobody, themselves included, a Core or Faculty.
 */
export function managesAccounts(who: Viewer, role: string, coresMayAppointCrs: boolean): boolean {
  if (!isRole(role)) {
    return false;
  }
  return isFaculty(who) || (isAdmin(who)
    && (role === 'ASOO_CORE' || (role === 'CAPTAIN' && coresMayAppointCrs)));
}

export function require(allowed: boolean, who: Viewer, action: string): void {
  if (!allowed) {
    const role = roleOf(who);
    throw new Problem(`Permission denied: ${role ? `A ${roleLabel(role)}` : 'A public visitor'} is `
      + `not allowed to ${action}.`);
  }
}
