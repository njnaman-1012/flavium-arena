import type { Category, Match, Registration } from '../model/types';
import { branchLine, hasScore, winner } from '../model/words';
import { compareNames } from './medals';

export interface StandingRow {
  who: Registration;
  detail: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scored: number;
  conceded: number;
  points: number;
}

/** The points table of a league. Only official results of approved entries count. */
export function standings(category: Pick<Category, 'isTeam' | 'ptsWin' | 'ptsDraw' | 'ptsLoss'>,
  entries: Registration[], matches: Match[]): StandingRow[] {
  const rows = new Map<string, StandingRow>(entries.filter((who) => who.approved).map((who) =>
    [who.id, {
      who, detail: category.isTeam ? '' : branchLine(who),
      played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0,
    }]));
  for (const match of matches) {
    const [a, b] = [rows.get(match.a.id), rows.get(match.b.id)];
    if (!match.isFinal || !hasScore(match) || !a || !b) {
      continue;
    }
    a.played++;
    b.played++;
    a.scored += match.scoreA;
    a.conceded += match.scoreB;
    b.scored += match.scoreB;
    b.conceded += match.scoreA;
    const won = winner(match);
    if (won === null) {
      a.drawn++;
      b.drawn++;
      a.points += category.ptsDraw;
      b.points += category.ptsDraw;
    } else {
      const [first, second] = won === 'a' ? [a, b] : [b, a];
      first.won++;
      second.lost++;
      first.points += category.ptsWin;
      second.points += category.ptsLoss;
    }
  }
  return [...rows.values()].sort((x, y) => y.points - x.points || difference(y) - difference(x)
    || y.scored - x.scored || compareNames(x.who.name, y.who.name));
}

export const difference = (row: StandingRow): number => row.scored - row.conceded;
