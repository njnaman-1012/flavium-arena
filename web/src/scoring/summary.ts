import type { RuleSet } from '../model/rules';
import type { Attempt, Entry, Match, Period, Round } from '../model/types';
import { hasScore, sideShort, winner } from '../model/words';

// What the score of a match and the result of a race or throw say in words.

export function periodName(rules: RuleSet, number: number): string {
  const count = rules.int('periods', 0);
  if (count > 0 && number === count + 1) {
    return 'Extra time';
  }
  if (count > 0 && number === count + 2) {
    return 'Shoot-out';
  }
  return `${rules.get('period_name', 'Period')} ${number}${count > 0 ? ` of ${count}` : ''}`;
}

export function resultInWords(m: Match): string {
  if (!hasScore(m)) {
    return 'No result yet';
  }
  const won = winner(m);
  if (!won) {
    return 'Draw';
  }
  return m.scoreA === m.scoreB ? `Draw. ${sideShort(m[won])} won the tie-break`
    : `${sideShort(m[won])} won`;
}

export function cricketInWords(m: Match, innings: Period[]): string {
  const [first, second] = innings;
  if (!first) {
    return 'Runs. No innings entered yet';
  }
  if (!second) {
    return `Runs. Target for the side batting second: ${first.scoreA + 1}`;
  }
  if (m.status !== 'COMPLETED') {
    return `Runs. Chasing ${first.scoreA + 1}`;
  }
  const batting = (p: Period) => sideShort(p.side === 'A' ? m.a : m.b);
  if (second.scoreA > first.scoreA) {
    const left = Math.max(1, m.category.rules.int('team_min', 11) - 1) - second.wickets;
    return `${batting(second)} won by ${left} wickets`;
  }
  if (second.scoreA < first.scoreA) {
    return `${batting(first)} won by ${first.scoreA - second.scoreA} runs`;
  }
  const won = winner(m);
  return won && m.scoreA === m.scoreB
    ? `Scores level. ${sideShort(m[won])} won the super over (${m.penA} - ${m.penB})`
    : 'Scores level';
}

const two = (n: number) => String(n).padStart(2, '0');

/** 12.34, or 1:02.35 from one minute on. */
export function timeText(ms: number): string {
  const rest = ms % 60000;
  const seconds = `${Math.floor(rest / 1000)}.${two(Math.floor((rest % 1000) / 10))}`;
  const minutes = Math.floor(ms / 60000);
  return minutes === 0 ? seconds : `${minutes}:${rest < 10000 ? '0' : ''}${seconds}`;
}

export const distanceText = (cm: number): string => `${Math.floor(cm / 100)}.${two(cm % 100)}`;

/** The result of one entrant: DQ, a time or a distance; empty when there is none yet. */
export function entryBadge(measured: boolean, e: Entry): string {
  if (e.resultStatus) {
    return e.resultStatus;
  }
  if (measured) {
    return e.bestCm === null ? '' : `${distanceText(e.bestCm)} m`;
  }
  return e.timeMs === null ? '' : timeText(e.timeMs);
}

export const attemptText = (a: Attempt): string =>
  (a.foul || a.distanceCm === null ? 'foul' : distanceText(a.distanceCm));

export const attemptList = (attempts: Attempt[]): string =>
  attempts.map((a) => `${a.number}: ${attemptText(a)}`).join('   ');

export function roundRules({ category: { rules, engine }, isHeat }: Round): string {
  if (engine === 'MEASURED') {
    const finalists = Math.max(0, rules.int('finalists', 0));
    const extra = finalists > 0 ? Math.max(0, rules.int('extra_attempts', 0)) : 0;
    return `Attempts: ${Math.max(1, rules.int('attempts', 3))}`
      + (extra > 0 ? `, then ${extra} more for the best ${finalists}` : '');
  }
  const fastest = rules.int('fastest_losers', 0);
  return `Lanes: ${Math.max(1, rules.int('lanes', 8))}`
    + (isHeat ? `\nQualifying: first ${rules.int('qualify_per_heat', 0)} of each heat` : '')
    + (isHeat && fastest > 0 ? `, plus the ${fastest} fastest of the rest` : '');
}
