import type { Category, Match, Registration, Round } from './types';

// The short texts of the Android model classes, word for word.

const YEAR_IN_NAME = new RegExp('(?<![a-z0-9])(?:([1-4])\\s*(?:st|nd|rd|th)[\\s-]*(?:year|yr)'
  + '|(first|second|third|fourth)[\\s-]*(?:year|yr)|(?:year|yr)[\\s-]*([1-4]))(?![a-z0-9])', 'g');

/** The year a branch name already says ("2nd Year IT"), or 0 when it says none or several. */
export function yearInName(name: string): number {
  const years = new Set([...name.toLowerCase().matchAll(YEAR_IN_NAME)].map(([, digit, word, last]) =>
    (word ? ['first', 'second', 'third', 'fourth'].indexOf(word) + 1 : Number(digit ?? last))));
  return years.size === 1 ? [...years][0]! : 0;
}

/** The branch with the year, unless its name already contains that year. */
export function branchLine(r: Pick<Registration, 'branchName' | 'year'>): string {
  const says = r.branchName && r.year >= 1 && r.year <= 4 && yearInName(r.branchName) !== r.year;
  return says ? `${r.branchName} — Year ${r.year}` : r.branchName;
}

/** A team is named after its branch and year, with a label when a branch has several. */
export const teamName = (branchName: string, year: number, label: string): string =>
  branchLine({ branchName, year }) + (label.trim() ? ` (${label.trim()})` : '');

export const memberCount = (r: Registration): number =>
  (r.members.trim() === '' ? 0 : r.members.trim().split('\n').length);

export const isRace = (c: Category): boolean => c.engine === 'TIMED' || c.engine === 'MEASURED';
export const hasHeats = (c: Category): boolean => c.engine === 'TIMED' && c.rules.isYes('heats');
export const typeLabel = (c: Category): string => (c.isTeam ? 'Team' : 'Individual');

export function formatLabel(c: Category): string {
  if (c.engine === 'TIMED') {
    return 'Race';
  }
  if (c.engine === 'MEASURED') {
    return 'Field event';
  }
  return c.isKnockout ? 'Knockout' : 'League';
}

export function sizeText(c: Category): string {
  if (!c.isTeam) {
    return '1 participant';
  }
  return c.minSize === c.maxSize ? `${c.minSize} players` : `${c.minSize} to ${c.maxSize} players`;
}

export const hasScore = (m: Match): m is Match & { scoreA: number; scoreB: number } =>
  m.scoreA !== null && m.scoreB !== null;

export const scoreText = (m: Match): string =>
  (hasScore(m) ? `${m.scoreA} - ${m.scoreB}` : '- : -');

export const isUnderway = (m: Match): boolean => m.status === 'LIVE' || m.status === 'PAUSED';
export const matchStatus = (m: Match): string => (m.isFinal ? 'FINAL' : m.status);
export const roundStatus = (r: Round): string => (r.isFinal ? 'OFFICIAL' : r.status);
export const roundTitle = (r: Round): string => (r.isHeat ? `Heat ${r.heatNumber}` : 'Final');
export const when = (x: { date: string; time: string }): string =>
  (x.time ? `${x.date} ${x.time}` : x.date);

/** The winner, also of a level match that a shoot-out, tie-break or super over decided. */
export function winner(m: Match): 'a' | 'b' | null {
  if (!hasScore(m)) {
    return null;
  }
  if (m.scoreA !== m.scoreB) {
    return m.scoreA > m.scoreB ? 'a' : 'b';
  }
  if (m.penA !== null && m.penB !== null && m.penA !== m.penB) {
    return m.penA > m.penB ? 'a' : 'b';
  }
  return null;
}

/** A side as lists show it: a single person with the code of the branch. */
export const sideText = (side: Registration): string =>
  (!side.category.isTeam && side.branchCode ? `${side.name} (${side.branchCode})` : side.name);

/** A side where there is little room: a team as "IT Y3". */
export function sideShort(side: Registration): string {
  if (!side.category.isTeam || !side.branchCode) {
    return side.name;
  }
  return side.year > 0 ? `${side.branchCode} Y${side.year}` : side.branchCode;
}
