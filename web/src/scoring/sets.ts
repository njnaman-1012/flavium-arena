import { RuleSet } from '../model/rules';

/** How the sets, games or frames of a category are won. */
export class SetRules {
  readonly unit: string;
  readonly bestOf: number;
  readonly pointByPoint: boolean;
  private readonly target: number;
  private readonly winBy: number;
  private readonly cap: number;
  private readonly decidingTarget: number;
  private readonly tiebreak: boolean;
  private readonly tiebreakAt: number;
  private readonly decidingMatchTiebreak: boolean;

  constructor(rules: RuleSet) {
    this.unit = rules.get('set_unit', 'Set');
    this.bestOf = Math.max(1, rules.int('sets_best_of', 1));
    this.target = Math.max(1, rules.int('set_target', 1));
    this.winBy = Math.max(1, rules.int('set_win_by', 1));
    this.cap = Math.max(0, rules.int('set_cap', 0));
    this.decidingTarget = Math.max(0, rules.int('deciding_target', 0));
    this.tiebreak = rules.isYes('tiebreak');
    this.tiebreakAt = rules.int('tiebreak_at', this.target);
    this.decidingMatchTiebreak = rules.get('deciding_set').startsWith('Match tie-break');
    this.pointByPoint = rules.has('point_scoring');
  }

  private isDeciding(set: number): boolean {
    return this.bestOf > 1 && set === this.bestOf;
  }

  private targetOf(set: number): number {
    if (this.isDeciding(set)) {
      return this.decidingMatchTiebreak ? 10 : this.decidingTarget || this.target;
    }
    return this.target;
  }

  /** Who won this set with this score; null while it is still being played. */
  winnerOf(set: number, a: number, b: number): 'a' | 'b' | null {
    const [high, low] = [Math.max(a, b), Math.min(a, b)];
    const matchTiebreak = this.isDeciding(set) && this.decidingMatchTiebreak;
    const cap = matchTiebreak || this.cap < this.targetOf(set) ? 0 : this.cap;
    const finished = (high >= this.targetOf(set) && high - low >= (matchTiebreak ? 2 : this.winBy))
      || (cap > 0 && high >= cap)
      || (this.tiebreak && !matchTiebreak && high === this.tiebreakAt + 1 && low === this.tiebreakAt);
    return a === b || !finished ? null : a > b ? 'a' : 'b';
  }
}

/** The points inside a game of tennis. */
export function tennisLabel(a: number, b: number): string {
  if (a >= 3 && b >= 3) {
    return a === b ? 'Deuce' : a > b ? 'Advantage A' : 'Advantage B';
  }
  const names = ['0', '15', '30', '40'];
  return `${names[Math.min(a, 3)]} - ${names[Math.min(b, 3)]}`;
}
