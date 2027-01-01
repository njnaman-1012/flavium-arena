import type { Match, Registration, Round } from '../model/types';
import {
  branchLine, hasScore, matchStatus, memberCount, roundStatus, roundTitle, scoreText, sideText,
  when,
} from '../model/words';
import type { MedalWin } from '../scoring/medals';
import type { CardText } from './parts';
import { sportPicture } from './sportPicture';

// What the cards and pop-ups say: the texts of Ui.java and MedalsActivity, word for word.

const place = (venue: string) => (venue ? `, ${venue}` : '');
const scoreBadge = (m: Match) => matchStatus(m) + (hasScore(m) ? `\n${scoreText(m)}` : '');

export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const matchCard = (m: Match): CardText => ({
  to: `/match/${m.id}`,
  title: `${sideText(m.a)} vs ${sideText(m.b)}`,
  text: `${m.category.sport.name}, ${m.category.name}, ${m.round}\n${when(m)}${place(m.venue)}`,
  badge: scoreBadge(m),
  picture: sportPicture(m.category.sport.name),
});

export function knockoutCard(m: Match, through: string | null): CardText {
  const text = through !== null ? `Went through: ${through}`
    : m.isFinal ? 'Level: no winner recorded' : `${when(m)}${place(m.venue)}`;
  return { ...matchCard(m), text };
}

export const roundCard = (r: Round, withCategory: boolean): CardText => ({
  to: `/round/${r.id}`,
  title: withCategory ? `${r.category.name}: ${roundTitle(r)}` : roundTitle(r),
  text: `${withCategory ? `${r.category.sport.name}\n` : ''}${when(r)}${place(r.venue)}\n`
    + count(r.entryCount, 'entrant', 'entrants'),
  badge: roundStatus(r),
  picture: sportPicture(r.category.sport.name),
});

export const medalCard = ({ medal, category, who }: MedalWin): CardText => ({
  to: `/standings/${category.id}`,
  title: who.name,
  text: `${memberCount(who) > 0 || !who.branchName ? '' : `${who.branchName}\n`}`
    + `${category.sport.name}, ${category.name}`,
  badge: medal,
  picture: sportPicture(category.sport.name),
});

/** "organiser": the person may see its status and the phone number. */
export function registrationSummary(r: Registration, team: boolean, organiser: boolean): string {
  return r.name + (team ? '' : `\n${branchLine(r)}`) + (organiser ? `\nStatus: ${r.status}` : '')
    + (team && r.captain ? `\nTeam captain: ${r.captain}` : '') + (r.phone ? `\nPhone: ${r.phone}` : '')
    + (team ? `\n\nMembers\n${r.members}` : '');
}
