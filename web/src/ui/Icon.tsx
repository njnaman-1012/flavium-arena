import icons from './icons.json';

export type IconName = keyof typeof icons;

/** One of the line icons of the Android app. It is decoration: the text next to it speaks. */
export function Icon({ name }: { name: IconName }) {
  const paths: { d: string; filled?: boolean }[] = icons[name];
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {paths.map((path) => <path key={path.d} d={path.d} className={path.filled ? 'filled' : ''} />)}
    </svg>
  );
}
