import type { RuleSet } from './rules';

export type Engine = 'SCORE' | 'SETS' | 'CRICKET' | 'RESULT' | 'TIMED' | 'MEASURED';

export interface Branch {
  id: string;
  name: string;
  code: string;
  active: boolean;
}

export interface Sport {
  id: string;
  name: string;
  description: string;
  templateKey: string;
}

export interface Category {
  id: string;
  name: string;
  sport: Sport;
  isTeam: boolean;
  minSize: number;
  maxSize: number;
  deadline: string;
  isKnockout: boolean;
  ptsWin: number;
  ptsDraw: number;
  ptsLoss: number;
  engine: Engine;
  rules: RuleSet;
}

/** A team or a participant. Its branch is empty when it has none. */
export interface Registration {
  id: string;
  name: string;
  category: Category;
  branchId: string | null;
  branchName: string;
  branchCode: string;
  year: number;
  teamLabel: string;
  captain: string;
  /** Empty for everyone who may not see it. */
  phone: string;
  members: string;
  /** PENDING, APPROVED or REJECTED. */
  status: string;
  approved: boolean;
}

export interface Match {
  id: string;
  category: Category;
  a: Registration;
  b: Registration;
  date: string;
  time: string;
  venue: string;
  round: string;
  status: string;
  scoreA: number | null;
  scoreB: number | null;
  /** A shoot-out, tie-break or super over, which decides a level match. */
  penA: number | null;
  penB: number | null;
  scoreNote: string;
  isFinal: boolean;
  liveLink: string;
  currentPeriod: number;
  /** Empty for a visitor: who scores the match, and who changed it last. */
  assignedTo: string | null;
  updatedAt: number;
  updatedBy: string | null;
  version: number;
}

/** One line of the administrative log. */
export interface LogLine {
  id: string;
  who: string;
  at: number;
  action: string;
  detail: string;
}

/** A set, game, period or innings. In cricket "scoreA" holds the runs of the side batting. */
export interface Period {
  id: string;
  number: number;
  side: string;
  scoreA: number;
  scoreB: number;
  wickets: number;
  balls: number;
  tbA: number;
  tbB: number;
  ptA: number;
  ptB: number;
}

export interface MatchEvent {
  id: string;
  minute: number;
  side: string;
  type: string;
  player: string;
}

/** One heat or the final of a race or throw. */
export interface Round {
  id: string;
  category: Category;
  isHeat: boolean;
  heatNumber: number;
  date: string;
  time: string;
  venue: string;
  status: string;
  isFinal: boolean;
  entryCount: number;
  assignedTo: string | null;
  updatedAt: number;
  updatedBy: string | null;
}

export interface Attempt {
  number: number;
  distanceCm: number | null;
  foul: boolean;
}

export interface Entry {
  id: string;
  who: Registration;
  lane: number;
  timeMs: number | null;
  bestCm: number | null;
  /** DQ, DNS or DNF; empty when the result counts. */
  resultStatus: string;
  position: number | null;
  qualified: boolean;
  attempts: Attempt[];
}
