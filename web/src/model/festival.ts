import type { LocalDb } from '../data/localDb';
import type { Row, TableName } from '../data/schema';
import {
  isFinalRound, isThirdPlaceRound, medalAt, MEDALS, medalsFor, medalTable, type MedalRow,
  type MedalWin,
} from '../scoring/medals';
import { standings, type StandingRow } from '../scoring/standings';
import { seesPrivate, type Account, type Viewer } from './access';
import { RuleSet } from './rules';
import type {
  Branch, Category, Engine, Entry, LogLine, Match, MatchEvent, Period, Registration, Round, Sport,
} from './types';
import { isRace, winner } from './words';

const text = (row: Row, column: string): string => String(row[column] ?? '');
const int = (row: Row, column: string): number => Number(row[column] ?? 0);
const textOrNull = (row: Row, column: string): string | null =>
  (row[column] === null || row[column] === undefined ? null : String(row[column]));
const intOrNull = (row: Row, column: string): number | null =>
  (row[column] === null || row[column] === undefined ? null : Number(row[column]));

type Sortable = string | number | boolean;

/** Orders by the first value that differs. What is level keeps the order it was stored in. */
function sorted<T>(list: T[], values: (item: T) => Sortable[]): T[] {
  return list.map((item) => ({ item, by: values(item) })).sort((x, y) => {
    const i = x.by.findIndex((value, at) => value !== y.by[at]);
    return i < 0 ? 0 : x.by[i]! < y.by[i]! ? -1 : 1;
  }).map(({ item }) => item);
}

/** Names as the database of Android compares them: A to Z without upper and lower case. */
const noCase = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * The festival as the screens read it, in the order of the Android app (the queries of
 * SqliteArenaRepository, MatchStore, EventStore, RegistrationStore and AccountStore). What a
 * person may not see is hidden by registrationsFor() and by the screens. One object shows one
 * moment: after a change, festivalOf() makes a new one. A row whose parent has not arrived
 * yet is left out until it has.
 */
export class Festival {
  private readonly lists = new Map<string, unknown>();

  constructor(private readonly db: LocalDb) {}

  /** Every list is worked out once. */
  private once<T>(name: string, make: () => T): T {
    if (!this.lists.has(name)) {
      this.lists.set(name, make());
    }
    return this.lists.get(name) as T;
  }

  private rows<T>(table: TableName, read: (row: Row) => T | null): T[] {
    return this.db.all(table).map(read).filter((item) => item !== null);
  }

  private byId<T extends { id: string }>(name: string, list: () => T[]): Map<string, T> {
    return this.once(`${name} by id`, () => new Map(list().map((item) => [item.id, item])));
  }

  // ----- Branches, sports, categories -----

  branches(): Branch[] {
    return this.once('branches', () => sorted(this.rows('branches', (r) => ({
      id: text(r, 'id'), name: text(r, 'name'), code: text(r, 'code'), active: int(r, 'active') === 1,
    })), (b) => [noCase(b.name)]));
  }

  branch(id: string): Branch | undefined {
    return this.byId('branches', () => this.branches()).get(id);
  }

  sports(): Sport[] {
    return this.once('sports', () => sorted(this.rows('sports', (r) => ({
      id: text(r, 'id'), name: text(r, 'name'), description: text(r, 'description'),
      templateKey: text(r, 'template_key'),
    })), (s) => [noCase(s.name)]));
  }

  sport(id: string): Sport | undefined {
    return this.byId('sports', () => this.sports()).get(id);
  }

  /** Every category: by sport, then by name. */
  categories(): Category[] {
    return this.once('categories', () => sorted(this.rows('categories', (r) => {
      const sport = this.sport(text(r, 'sport_id'));
      return sport ? {
        id: text(r, 'id'), name: text(r, 'name'), sport, isTeam: r.type === 'TEAM',
        minSize: int(r, 'min_size'), maxSize: int(r, 'max_size'), deadline: text(r, 'deadline'),
        isKnockout: r.format === 'KNOCKOUT', ptsWin: int(r, 'pts_win'), ptsDraw: int(r, 'pts_draw'),
        ptsLoss: int(r, 'pts_loss'), engine: text(r, 'engine') as Engine,
        rules: new RuleSet(text(r, 'rules')),
      } : null;
    }), (c) => [noCase(c.sport.name), noCase(c.name)]));
  }

  categoriesOf(sport: string): Category[] {
    return this.categories().filter((c) => c.sport.id === sport);
  }

  category(id: string): Category | undefined {
    return this.byId('categories', () => this.categories()).get(id);
  }

  // ----- Accounts and settings: only on the device of an organiser -----

  accounts(): Account[] {
    return this.once('accounts', () => sorted(this.rows('users', (r) => {
      const branch = this.branch(text(r, 'branch_id'));
      const sports = this.sports().filter((s) => this.db.get('coach_sports', `${r.id}|${s.id}`));
      return {
        id: text(r, 'id'), name: text(r, 'name'), email: text(r, 'email'), role: text(r, 'role'),
        active: int(r, 'active') === 1, branchId: branch?.id ?? null, branchName: branch?.name ?? '',
        sportIds: sports.map((s) => s.id), sportNames: sports.map((s) => s.name).join(', '),
      };
    }), (a) => [a.name])); // capitals first, as on Android
  }

  account(id: string | null): Account | undefined {
    return id === null ? undefined : this.byId('accounts', () => this.accounts()).get(id);
  }

  setting(name: string): boolean {
    return this.db.get('settings', name)?.value === 1;
  }

  /** The newest 200 lines of the administrative log. */
  log(): LogLine[] {
    return sorted(this.db.all('admin_audit').reverse(), (r) => [-int(r, 'changed_at')]).slice(0, 200)
      .map((r) => ({
        id: text(r, 'id'), who: text(r, 'actor_name'), at: int(r, 'changed_at'),
        action: text(r, 'action'), detail: text(r, 'detail'),
      }));
  }

  // ----- Registrations -----

  private everyRegistration(): Registration[] {
    return this.once('registrations', () => sorted(this.rows('registrations', (r) => {
      const category = this.category(text(r, 'category_id'));
      const branch = this.branch(text(r, 'branch_id'));
      return category ? {
        id: text(r, 'id'), name: text(r, 'name'), category, branchId: branch?.id ?? null,
        branchName: branch?.name ?? '', branchCode: branch?.code ?? '', year: int(r, 'year'),
        teamLabel: text(r, 'team_label'), captain: text(r, 'contact_name'),
        phone: text(r, 'contact_phone'), members: text(r, 'members'), status: text(r, 'status'),
        approved: r.status === 'APPROVED',
      } : null;
    }), (r) => [noCase(r.category.sport.name), noCase(r.category.name), noCase(r.name)]));
  }

  private entrant(row: Row, column: string): Registration | undefined {
    return this.registration(text(row, column));
  }

  /** As it is stored here: for the checks of manage/, and for a form of somebody who may edit. */
  registration(id: string): Registration | undefined {
    return this.byId('registrations', () => this.everyRegistration()).get(id);
  }

  /** The approved entries: those that play. */
  registrations(category: string): Registration[] {
    return this.registrationsFor(null, { category });
  }

  /** What this person may see: others than organisers only what is approved, without the phone. */
  registrationsFor(who: Viewer, of: { category: string } | { branch: string }): Registration[] {
    return this.everyRegistration().filter((r) =>
      ('category' in of ? r.category.id === of.category : r.branchId === of.branch)).flatMap((r) =>
      (seesPrivate(who, r.category.sport.id, r.branchId) ? [r] : r.approved ? [{ ...r, phone: '' }] : []));
  }

  /** The numbers on the Home tab of Faculty and Core. */
  waiting(): { registrations: number; results: number } {
    return {
      registrations: this.everyRegistration().filter((r) => r.status === 'PENDING').length,
      results: this.matches().filter((m) => m.status === 'COMPLETED' && !m.isFinal).length,
    };
  }

  // ----- Matches -----

  matches(category?: string): Match[] {
    const all = this.once('matches', () => sorted(this.rows('matches', (r) => {
      const [a, b] = [this.entrant(r, 'team_a_id'), this.entrant(r, 'team_b_id')];
      const played = this.category(text(r, 'category_id'));
      return a && b && played ? {
        id: text(r, 'id'), category: played, a, b, date: text(r, 'match_date'),
        time: text(r, 'match_time'), venue: text(r, 'venue'), round: text(r, 'round'),
        status: text(r, 'status'), scoreA: intOrNull(r, 'score_a'), scoreB: intOrNull(r, 'score_b'),
        penA: intOrNull(r, 'pen_a'), penB: intOrNull(r, 'pen_b'), scoreNote: text(r, 'score_note'),
        isFinal: int(r, 'is_final') === 1, liveLink: text(r, 'external_url'),
        currentPeriod: int(r, 'current_period'), assignedTo: textOrNull(r, 'assigned_to'),
        updatedAt: int(r, 'updated_at'), updatedBy: textOrNull(r, 'updated_by'), version: int(r, 'version'),
      } : null;
    }), (m) => [m.date, m.time, m.round]));
    return category === undefined ? all : all.filter((m) => m.category.id === category);
  }

  matchesOfBranch(branch: string): Match[] {
    return this.matches().filter((m) => m.a.branchId === branch || m.b.branchId === branch);
  }

  match(id: string): Match | undefined {
    return this.byId('matches', () => this.matches()).get(id);
  }

  periods(match: string): Period[] {
    return sorted(this.rows('match_periods', (r) => (r.match_id !== match ? null : {
      id: text(r, 'id'), number: int(r, 'number'), side: text(r, 'side'), scoreA: int(r, 'score_a'),
      scoreB: int(r, 'score_b'), wickets: int(r, 'wickets'), balls: int(r, 'balls'),
      tbA: int(r, 'tb_a'), tbB: int(r, 'tb_b'), ptA: int(r, 'pt_a'), ptB: int(r, 'pt_b'),
    })), (p) => [p.number]);
  }

  events(match: string): MatchEvent[] {
    return sorted(this.db.where('match_events', (r) => r.match_id === match),
      (r) => [int(r, 'minute'), int(r, 'created_at')]).map((r) => ({
      id: text(r, 'id'), minute: int(r, 'minute'), side: text(r, 'side'), type: text(r, 'type'),
      player: text(r, 'player'),
    }));
  }

  // ----- Heats and finals -----

  /** Of one category: the heats, then the final. Of the whole festival: by date. */
  rounds(category?: string): Round[] {
    const all = this.once('rounds', () => {
      const entries = new Map<string, number>();
      for (const e of this.db.all('event_entries')) {
        entries.set(text(e, 'round_id'), (entries.get(text(e, 'round_id')) ?? 0) + 1);
      }
      return this.rows('event_rounds', (r): Round | null => {
        const run = this.category(text(r, 'category_id'));
        return run ? {
          id: text(r, 'id'), category: run, isHeat: r.stage === 'HEAT',
          heatNumber: int(r, 'heat_number'), date: text(r, 'event_date'), time: text(r, 'event_time'),
          venue: text(r, 'venue'), status: text(r, 'status'), isFinal: int(r, 'is_final') === 1,
          entryCount: entries.get(text(r, 'id')) ?? 0, assignedTo: textOrNull(r, 'assigned_to'),
          updatedAt: int(r, 'updated_at'), updatedBy: textOrNull(r, 'updated_by'),
        } : null;
      });
    });
    return category === undefined
      ? sorted(all, (r) => [r.date, r.time, noCase(r.category.name), !r.isHeat, r.heatNumber])
      : sorted(all.filter((r) => r.category.id === category), (r) => [!r.isHeat, r.heatNumber]);
  }

  round(id: string): Round | undefined {
    return this.rounds().find((r) => r.id === id);
  }

  /** The placed entrants first, then the rest by lane. */
  entries(round: string): Entry[] {
    return sorted(this.rows('event_entries', (r): Entry | null => {
      const who = r.round_id === round ? this.entrant(r, 'registration_id') : undefined;
      return who ? {
        id: text(r, 'id'), who, lane: int(r, 'lane'), timeMs: intOrNull(r, 'time_ms'),
        bestCm: intOrNull(r, 'best_cm'), resultStatus: text(r, 'result_status'),
        position: intOrNull(r, 'position'), qualified: int(r, 'qualified') === 1,
        attempts: sorted(this.db.where('event_attempts', (a) => a.entry_id === r.id).map((a) => ({
          number: int(a, 'number'), distanceCm: intOrNull(a, 'distance_cm'), foul: int(a, 'foul') === 1,
        })), (a) => [a.number]),
      } : null;
    }), (e) => [e.position === null, e.position ?? 0, e.lane]);
  }

  // ----- Standings and medals -----

  standings(category: Category): StandingRow[] {
    return standings(category, this.registrations(category.id), this.matches(category.id));
  }

  medals(category?: string): MedalWin[] {
    const all = this.once('medals', () => this.categories().flatMap((c) => this.medalsIn(c)));
    return category === undefined ? all : all.filter((win) => win.category.id === category);
  }

  medalTable(): MedalRow[] {
    return this.once('medal table', () => medalTable(this.medals(), this.branches()));
  }

  /**
   * Nothing is stored: medals follow from the official results.
   *   Race or throw   the positions in the final, once it is official
   *   Knockout        winner and loser of the fixture named "Final"; bronze goes to the
   *                   winner of a "Third place" fixture, if one is played
   *   League          the first places of the table, once every fixture is final
   */
  private medalsIn(category: Category): MedalWin[] {
    const count = medalsFor(category.rules.get('medals'));
    const found: MedalWin[] = [];
    const award = (who: Registration, position: number) => {
      const medal = medalAt(position, count);
      if (medal) {
        found.push({ medal, category: who.category, who });
      }
    };
    if (count === 0) {
      return found;
    }
    if (isRace(category)) {
      for (const round of this.rounds(category.id).filter((r) => !r.isHeat && r.isFinal)) {
        this.entries(round.id).forEach((e) => e.position !== null && award(e.who, e.position));
      }
    } else if (category.isKnockout) {
      for (const match of this.matches(category.id)) {
        const won = match.isFinal ? winner(match) : null;
        if (won && isFinalRound(match.round)) {
          award(match[won], 1);
          award(match[won === 'a' ? 'b' : 'a'], 2);
        } else if (won && isThirdPlaceRound(match.round)) {
          award(match[won], 3);
        }
      }
    } else {
      const matches = this.matches(category.id);
      if (matches.length > 0 && matches.every((m) => m.isFinal)) {
        this.standings(category).slice(0, 3)
          .forEach((row, i) => row.played > 0 && award(row.who, i + 1));
      }
    }
    return sorted(found, (win) => [MEDALS.indexOf(win.medal)]);
  }
}

const latest = new WeakMap<LocalDb, { version: number; festival: Festival }>();

export function festivalOf(db: LocalDb): Festival {
  const known = latest.get(db);
  if (known?.version === db.version()) {
    return known.festival;
  }
  const festival = new Festival(db);
  latest.set(db, { version: db.version(), festival });
  return festival;
}
