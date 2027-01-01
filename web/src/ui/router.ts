import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/** One step in the history of the browser. Opening the same address twice makes two of them. */
interface Step {
  path: string;
  id: string;
}

interface State {
  id?: string;
  /** False for the first page that was opened: nothing of the app lies behind it. */
  inApp?: boolean;
}

const listeners = new Set<() => void>();
/** What a screen wants to find again when the person comes back to it. */
const kept = new Map<string, unknown>();

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const state = (): State => (history.state as State | null) ?? {};

function read(): Step {
  if (!state().id) {
    history.replaceState({ ...state(), id: newId() }, '');
  }
  return { path: location.pathname, id: state().id! };
}

let current = read();

function moved(): void {
  current = read();
  listeners.forEach((listener) => listener());
}
addEventListener('popstate', moved);

export function go(path: string, replace = false): void {
  if (path === location.pathname && !replace) {
    return;
  }
  if (replace) {
    history.replaceState({ inApp: state().inApp, id: newId() }, '', path);
  } else {
    history.pushState({ inApp: true, id: newId() }, '', path);
  }
  moved();
}

/** The arrow of an inner screen: the previous screen, or its parent when there is none. */
export function back(parent: string): void {
  if (state().inApp) {
    history.back();
  } else {
    go(parent, true);
  }
}

/** The id of the screen that is open now. */
export const stepId = (): string => current.id;

export function useStep(): Step {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => current);
}

/** Like useState, but the value is there again after going back to this screen. */
export function useKept<T>(name: string, first: T): [T, (value: T) => void] {
  const [key] = useState(() => `${current.id} ${name}`);
  const [value, set] = useState<T>(() => (kept.has(key) ? kept.get(key) as T : first));
  return [value, useCallback((next: T) => {
    kept.set(key, next);
    set(next);
  }, [key])];
}

/** Keeps how far a screen was scrolled. */
export function useKeptScroll() {
  const place = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = place.current!;
    const key = `${current.id} scroll`;
    element.scrollTop = Number(kept.get(key) ?? 0);
    const note = () => kept.set(key, element.scrollTop);
    element.addEventListener('scroll', note, { passive: true });
    return () => element.removeEventListener('scroll', note);
  }, []);
  return place;
}
