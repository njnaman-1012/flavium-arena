import {
  createContext, useContext, useState, type ComponentProps, type ReactNode, type UIEvent,
} from 'react';
import type { Festival } from '../model/festival';
import type { MedalRow } from '../scoring/medals';
import { showMessage } from './dialogs';
import { Icon } from './Icon';
import { back, go, useKeptScroll } from './router';
import { count } from './words';

export const FestivalContext = createContext<Festival | null>(null);
/** The festival as it is now. A screen that uses it is drawn again after every change. */
export const useFestival = (): Festival => useContext(FestivalContext)!;

/** A link inside the app. */
export function Link({ to, ...rest }: { to: string } & ComponentProps<'a'>) {
  return <a {...rest} href={to} onClick={(event) => { event.preventDefault(); go(to); }} />;
}

/** The part of the page that scrolls. */
export function Main({ className, children }: { className?: string; children: ReactNode }) {
  return <main ref={useKeptScroll()} className={className}>{children}</main>;
}

/** An inner screen, with the back arrow that an iPhone does not have itself. */
export function Screen({ title, parent, downloads, children }: {
  title: string; parent: string; downloads?: true; children: ReactNode;
}) {
  return (
    <>
      <header>
        <button type="button" aria-label="Back" onClick={() => back(parent)}><Icon name="back" /></button>
        <h1>{title}</h1>
        {downloads && (
          <button type="button" aria-label="Download" onClick={downloadsComeLater}>
            <Icon name="download" />
          </button>
        )}
      </header>
      <Main className="inner">{children}</Main>
    </>
  );
}

export const downloadsComeLater = () =>
  showMessage('Downloads are not in the web app yet. The Android app has them.');

/** Shown for a link to something that was removed or has not arrived. Android just closes. */
export function Gone({ title, parent }: { title: string; parent: string }) {
  return (
    <Screen title={title} parent={parent}>
      <Nothing title="Nothing to show"
        text="This was removed, or it has not reached this phone yet." />
    </Screen>
  );
}

/** The picture and message of an empty list. */
export function Nothing({ title = 'Nothing here yet',
  text = 'Items will appear here once they are added.', children }: {
  title?: string; text?: string; children?: ReactNode;
}) {
  return (
    <div className="nothing">
      <img src="/pictures/empty.svg" alt="" width="200" height="160" />
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}

export interface CardText {
  title: string;
  text?: string;
  badge?: string;
  picture?: string;
  /** Stands in the circle when there is no picture. */
  circle?: string;
  to?: string;
  onClick?: () => void;
}

/** One card of a list: round picture, title, text and a small badge. */
export function Card({ title, text, badge, picture, circle, to, onClick }: CardText) {
  const letter = circle ?? (title.trim().slice(0, 1).toUpperCase() || '?');
  const inside = (
    <>
      {picture ? <img src={picture} alt="" width="46" height="46" />
        : <span className={letter.length > 2 ? 'round small' : 'round'}>{letter}</span>}
      <span className="about"><strong>{title}</strong>{text && <span>{text}</span>}</span>
      {badge && <span className="badge">{badge}</span>}
    </>
  );
  if (to) {
    return <Link to={to} className="card">{inside}</Link>;
  }
  return onClick ? <button type="button" className="card" onClick={onClick}>{inside}</button>
    : <div className="card">{inside}</div>;
}

export function Cards({ cards }: { cards: (CardText & { id: string })[] }) {
  return <ul className="cards">{cards.map(({ id, ...card }) => <li key={id}><Card {...card} /></li>)}</ul>;
}

/** A wide card with a picture, used as a big menu entry. */
export function LinkCard({ to, picture, title, text }: {
  to: string; picture: string; title: string; text: string;
}) {
  return (
    <Link to={to} className="card link">
      <img src={`/pictures/${picture}.svg`} alt="" width="52" height="52" />
      <span className="about"><strong>{title}</strong><span>{text}</span></span>
      <Icon name="chevron" />
    </Link>
  );
}

export function MedalLine({ row, to }: { row: MedalRow; to: string }) {
  return (
    <Link to={to} className="card medals">
      <span className="round">{row.rank}</span>
      <span className="about">
        <strong>{row.branch.name}</strong><span>{count(row.total, 'medal', 'medals')}</span>
      </span>
      <span className="gold" aria-label={`${row.gold} gold`}>{row.gold}</span>
      <span className="silver" aria-label={`${row.silver} silver`}>{row.silver}</span>
      <span className="bronze" aria-label={`${row.bronze} bronze`}>{row.bronze}</span>
    </Link>
  );
}

/** Pages to swipe through, with a dot for each. */
export function Pager({ label, className, children }: {
  label: string; className: string; children: ReactNode[];
}) {
  const [page, setPage] = useState(0);
  const moved = ({ currentTarget: strip }: UIEvent<HTMLElement>) =>
    setPage(Math.round(strip.scrollLeft / strip.clientWidth));
  return (
    <div className={className}>
      <section className="pager" aria-label={label} tabIndex={0} onScroll={moved}>{children}</section>
      <div className="dots" aria-hidden="true">
        {children.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}
      </div>
    </div>
  );
}

export function Search({ hint, value, onChange }: {
  hint: string; value: string; onChange: (value: string) => void;
}) {
  return (
    <label className="search">
      <Icon name="search" />
      <input type="text" placeholder={hint} aria-label={hint} value={value} autoComplete="off"
        autoCorrect="off" enterKeyHint="search" onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function Choice({ label, value, options, onChange }: {
  label: string; value: string; options: [value: string, text: string][];
  onChange: (value: string) => void;
}) {
  return (
    <span className="choice">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <Icon name="chevron_down" />
    </span>
  );
}
