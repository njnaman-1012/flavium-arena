import type { Branch, Category, Registration } from '../model/types';

export const MEDALS = ['Gold', 'Silver', 'Bronze'] as const;
export type Medal = (typeof MEDALS)[number];

export interface MedalWin {
  medal: Medal;
  category: Category;
  who: Registration;
}

export interface MedalRow {
  branch: Pick<Branch, 'id' | 'name'>;
  rank: number;
  gold: number;
  silver: number;
  bronze: number;
  total: number;
}

/** How many medals a category awards, from its rule "medals". */
export function medalsFor(rule: string): number {
  const text = rule.toLowerCase();
  if (text.startsWith('no')) {
    return 0;
  }
  if (text === '' || text.includes('bronze')) {
    return 3;
  }
  return text.includes('silver') ? 2 : 1;
}

/** The medal of a position, or undefined when that position earns none. */
export const medalAt = (position: number, count: number): Medal | undefined =>
  (position <= count ? MEDALS[position - 1] : undefined);

export const isFinalRound = (round: string): boolean =>
  ['final', 'finals', 'the final', 'grand final'].includes(round.trim().toLowerCase());

export const isThirdPlaceRound = (round: string): boolean => /third|3rd|bronze/i.test(round);

/** Gold first, then silver, then bronze. Branches with the same medals share a rank. */
export function medalTable(wins: { medal: Medal; who: Pick<Registration, 'branchId'> }[],
  branches: Pick<Branch, 'id' | 'name' | 'active'>[]): MedalRow[] {
  const count = (branch: string, medal: Medal) =>
    wins.filter((win) => win.who.branchId === branch && win.medal === medal).length;
  const rows = branches.filter((b) => b.active).map((branch) => {
    const [gold, silver, bronze] = [count(branch.id, 'Gold'), count(branch.id, 'Silver'),
      count(branch.id, 'Bronze')];
    return { branch, rank: 0, gold, silver, bronze, total: gold + silver + bronze };
  });
  const byMedals = (x: MedalRow, y: MedalRow) =>
    y.gold - x.gold || y.silver - x.silver || y.bronze - x.bronze;
  rows.sort((x, y) => byMedals(x, y) || compareNames(x.branch.name, y.branch.name));
  rows.forEach((row, i) => {
    const above = rows[i - 1];
    row.rank = above && byMedals(above, row) === 0 ? above.rank : i + 1;
  });
  return rows;
}

/** Like compareToIgnoreCase in Java: letter by letter, not by the rules of a language. */
export function compareNames(x: string, y: string): number {
  const [a, b] = [x.toUpperCase().toLowerCase(), y.toUpperCase().toLowerCase()];
  return a < b ? -1 : a > b ? 1 : 0;
}
