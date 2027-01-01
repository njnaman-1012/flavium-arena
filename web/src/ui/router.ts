import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
addEventListener('popstate', tell);

export function go(path: string, replace = false): void {
  if (path !== location.pathname) {
    history[replace ? 'replaceState' : 'pushState']({ inApp: true }, '', path);
    tell();
  }
}

/** The arrow of an inner screen: the previous screen, or its tab when there is none. */
export function back(otherwise: string): void {
  if ((history.state as { inApp?: boolean } | null)?.inApp) {
    history.back();
  } else {
    go(otherwise, true);
  }
}

export function usePath(): string {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => location.pathname);
}
