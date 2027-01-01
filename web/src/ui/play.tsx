import type { Match, MatchEvent, Period } from '../model/types';
import {
  branchLine, hasHeats, isUnderway, matchStatus, memberCount, roundStatus, roundTitle, scoreText,
  sideShort, when,
} from '../model/words';
import { problemWithLink } from '../scoring/liveLink';
import { SetRules, tennisLabel } from '../scoring/sets';
import {
  attemptList, cricketInWords, entryBadge, periodName, resultInWords, roundRules,
} from '../scoring/summary';
import { showMessage } from './dialogs';
import { Cards, Choice, Gone, Nothing, Screen, Search, useFestival } from './parts';
import { useKept } from './router';
import { matchCard, roundCard } from './words';

// Fixtures, heats and finals: FixturesActivity, MatchDetailActivity, RoundsActivity and
// RoundDetailActivity.

const FILTERS: [string, string][] = [['', 'All matches'], ['UPCOMING', 'Upcoming'],
  ['LIVE', 'Live'], ['PAUSED', 'Paused'], ['COMPLETED', 'Completed'], ['POSTPONED', 'Postponed'],
  ['FINAL', 'Final results']];

/** The fixtures of one category, or of the whole festival. */
export function Fixtures({ category }: { category?: string }) {
  const festival = useFestival();
  const [query, setQuery] = useKept('search', '');
  const [filter, setFilter] = useKept('filter', '');
  const wanted = query.trim().toLowerCase();
  const found = festival.matches(category).filter((m) =>
    (filter === '' || (filter === 'FINAL' ? m.isFinal : m.status === filter))
    && [m.a.name, m.b.name, m.category.sport.name, m.category.name, m.venue, m.round].join(' ')
      .toLowerCase().includes(wanted));
  return (
    <Screen title="Fixtures and scores" parent={category ? `/category/${category}` : '/more'} downloads>
      <Search hint="Search team, sport, venue or round" value={query} onChange={setQuery} />
      <Choice label="Which fixtures" value={filter} options={FILTERS} onChange={setFilter} />
      <Cards cards={found.map((m) => ({ id: m.id, ...matchCard(m) }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}

/** What the big numbers mean: goals, sets, runs... */
function caption(m: Match, periods: Period[]): string {
  const { engine, rules } = m.category;
  if (engine === 'SETS') {
    const sets = new SetRules(rules);
    return `${sets.unit}s won (best of ${sets.bestOf})`;
  }
  if (engine === 'CRICKET') {
    return cricketInWords(m, periods);
  }
  if (engine === 'RESULT') {
    return resultInWords(m);
  }
  return [
    isUnderway(m) && m.currentPeriod > 0 && periodName(rules, m.currentPeriod),
    m.penA !== null && m.penB !== null && `Penalty shoot-out: ${m.penA} - ${m.penB}`,
    m.scoreNote,
  ].filter(Boolean).join('\n');
}

/** Name, score and state of one line: "Set 2", "15 - 14", "In play". */
interface Line {
  id: string;
  name: string;
  score: string;
  state: string;
}

function setLines(m: Match, periods: Period[]): Line[] {
  const sets = new SetRules(m.category.rules);
  return periods.map((p) => {
    const won = sets.winnerOf(p.number, p.scoreA, p.scoreB);
    const game = sets.pointByPoint && p.ptA + p.ptB > 0 ? `: ${tennisLabel(p.ptA, p.ptB)}` : '';
    return {
      id: p.id, name: `${sets.unit} ${p.number}`,
      score: `${p.scoreA} - ${p.scoreB}${p.tbA + p.tbB > 0 ? ` (${p.tbA}-${p.tbB})` : ''}`,
      state: won ? sideShort(m[won]) : `In play${game}`,
    };
  });
}

const inningsLines = (m: Match, periods: Period[]): Line[] => periods.map((p) => ({
  id: p.id, name: sideShort(p.side === 'A' ? m.a : m.b), score: `${p.scoreA}/${p.wickets}`,
  state: `${Math.floor(p.balls / 6)}.${p.balls % 6} overs`,
}));

const eventLines = (m: Match, events: MatchEvent[]): Line[] => events.map((e) => ({
  id: e.id, name: e.type + (e.player ? `\n${e.player}` : ''),
  score: e.minute > 0 ? `${e.minute}'` : '', state: sideShort(e.side === 'A' ? m.a : m.b),
}));

function Lines({ title, lines }: { title: string; lines: Line[] }) {
  return lines.length === 0 ? null : (
    <>
      <h2>{title}</h2>
      <ul className="lines">
        {lines.map((l) => (
          <li key={l.id}><span>{l.name}</span><strong>{l.score}</strong><em>{l.state}</em></li>
        ))}
      </ul>
    </>
  );
}

export function MatchPage({ id }: { id: string }) {
  const festival = useFestival();
  const match = festival.match(id);
  if (!match) {
    return <Gone title="Match" parent="/matches" />;
  }
  const { category } = match;
  const periods = festival.periods(id);
  const unit = new SetRules(category.rules).unit;
  const side = (who: Match['a']) => (category.isTeam ? who.name : `${who.name}\n${branchLine(who)}`);
  return (
    <Screen title="Match" parent="/matches">
      <section className="scoreboard">
        <span className="status">{matchStatus(match)}</span>
        <h2>{side(match.a)}</h2>
        <strong>{scoreText(match)}</strong>
        <h2>{side(match.b)}</h2>
        <p>{caption(match, periods)}</p>
      </section>
      {!match.isFinal && match.status === 'COMPLETED' && (
        <p className="provisional">Provisional result. It becomes official when Faculty or an
          authorised Core finalises it.</p>
      )}
      {category.engine === 'SETS'
        && <Lines title={`${unit} by ${unit.toLowerCase()}`} lines={setLines(match, periods)} />}
      {category.engine === 'CRICKET' && (
        <>
          <Lines title="Innings" lines={inningsLines(match, periods)} />
          <LiveLink link={match.liveLink} />
        </>
      )}
      <Lines title="Match events" lines={eventLines(match, festival.events(id))} />
      <p className="grey-card">
        {`${category.sport.name}, ${category.name}\nRound: ${match.round}\nWhen: ${when(match).trim()}\n`
          + `Venue: ${match.venue || 'to be announced'}`}
      </p>
    </Screen>
  );
}

function LiveLink({ link }: { link: string }) {
  if (!link) {
    return <p className="body centre">No CricHeroes link has been added to this fixture yet.</p>;
  }
  return (
    <>
      {problemWithLink(link) === null
        ? <a className="button" href={link.trim()} target="_blank" rel="noopener noreferrer">Open Live Score</a>
        : <button type="button" className="button" onClick={() =>
          showMessage('This fixture does not have a valid CricHeroes link.')}>Open Live Score</button>}
      <p className="body centre">Opens this match on CricHeroes. Scores there are not copied into this app.</p>
    </>
  );
}

export function Rounds({ id }: { id: string }) {
  const festival = useFestival();
  const category = festival.category(id);
  if (!category) {
    return <Gone title="Heats and finals" parent="/discover" />;
  }
  const rounds = festival.rounds(id);
  return (
    <Screen title={category.name} parent={`/category/${id}`} downloads>
      <p className="body">{hasHeats(category)
        ? 'This race is run in heats. The best of each heat go through to the final.'
        : 'Everyone competes in one final.'}</p>
      <Cards cards={rounds.map((r) => ({ id: r.id, ...roundCard(r, false) }))} />
      {rounds.length === 0 && (
        <Nothing title="Nothing scheduled yet"
          text="Heats and finals appear here as soon as they are scheduled." />
      )}
    </Screen>
  );
}

export function RoundPage({ id }: { id: string }) {
  const festival = useFestival();
  const round = festival.round(id);
  if (!round) {
    return <Gone title="Event" parent="/matches" />;
  }
  const { category } = round;
  const measured = category.engine === 'MEASURED';
  const entries = festival.entries(id);
  return (
    <Screen title="Event" parent="/matches">
      <section className="scoreboard">
        <span className="status">{roundStatus(round)}</span>
        <h2 className="big">{roundTitle(round)}</h2>
        <p>{category.sport.name}, {category.name}</p>
      </section>
      {!round.isFinal && round.status === 'COMPLETED' && (
        <p className="provisional">Provisional results. They become official when Faculty or an
          authorised Core confirms them.</p>
      )}
      <h2>Entrants</h2>
      <p className="body">{entries.length === 0 ? 'Nobody has been entered yet.'
        : measured ? 'The best valid attempt counts.' : 'The fastest time wins.'}</p>
      <Cards cards={entries.map((e) => {
        const badge = entryBadge(measured, e);
        return {
          id: e.id, title: e.who.name, circle: e.position === null ? '-' : String(e.position),
          text: [memberCount(e.who) > 0 ? '' : branchLine(e.who),
            measured ? attemptList(e.attempts) : `Lane ${e.lane}`].filter(Boolean).join('\n'),
          badge: e.qualified && !e.resultStatus && badge ? `${badge}\nQualified` : badge,
        };
      })} />
      <p className="grey-card">
        {`When: ${when(round)}\nVenue: ${round.venue || 'to be announced'}\n${roundRules(round)}`}
      </p>
    </Screen>
  );
}
