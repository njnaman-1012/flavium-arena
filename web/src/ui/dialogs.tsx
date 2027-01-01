import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { stepId } from './router';

// The pop-ups of the app. A message can come up over a form, which is still there afterwards.

interface Open {
  id: number;
  /** The screen it belongs to; null when it is for whatever screen comes next. */
  step: string | null;
  content: ReactNode;
}

let open: readonly Open[] = [];
let toast: { id: number; text: string } | null = null;
let last = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * Opens a pop-up. The function that is handed to it closes it. "stays": also when the screen
 * changes, like the message about the end of a session.
 */
export function show(content: (close: () => void) => ReactNode, stays = false): () => void {
  const id = ++last;
  const close = () => {
    open = open.filter((dialog) => dialog.id !== id);
    changed();
  };
  open = [...open, { id, step: stays ? null : stepId(), content: content(close) }];
  changed();
  return close;
}

interface Question {
  text: string;
  icon?: IconName;
  danger?: boolean;
  yes?: string;
  no?: string;
}

/** Asks before something is removed or made permanent. Closing it is a "no". */
export function ask({ text, icon = 'close', danger = true, yes = 'Yes', no = 'Cancel' }: Question):
Promise<boolean> {
  return new Promise((resolve) => {
    show((close) => {
      const answer = (yesOrNo: boolean) => () => { close(); resolve(yesOrNo); };
      return (
        <Dialog className="confirm" label={text} onClose={answer(false)}>
          <span className={danger ? 'circle danger' : 'circle'} aria-hidden="true"><Icon name={icon} /></span>
          <p>{text}</p>
          <button type="button" className="button" onClick={answer(true)}>{yes}</button>
          <button type="button" className="button soft" onClick={answer(false)}>{no}</button>
        </Dialog>
      );
    });
  });
}

/** A message with one button. */
export function showMessage(text: string, stays = false): void {
  show((close) => (
    <Dialog className="confirm" label={text} onClose={close}>
      <span className="circle" aria-hidden="true"><Icon name="info" /></span>
      <p>{text}</p>
      <button type="button" className="button" onClick={close}>OK</button>
    </Dialog>
  ), stays);
}

/** A list to choose one thing from. */
export function choose(title: string, items: { id: string; label: string }[],
  chosen: (id: string) => void): void {
  show((close) => (
    <Dialog className="choose" label={title} onClose={close}>
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => { close(); chosen(item.id); }}>{item.label}</button>
          </li>
        ))}
      </ul>
    </Dialog>
  ));
}

/** "Please wait" while something happens that must not be disturbed. */
export async function busy<T>(text: string, work: () => Promise<T>): Promise<T> {
  const close = show(() => (
    <Dialog className="busy" label={text} onClose={() => {}}><p role="status">{text}</p></Dialog>
  ), true);
  try {
    return await work();
  } finally {
    close();
  }
}

/** A short line at the bottom that goes away by itself. */
export function showToast(text: string): void {
  const id = ++last;
  toast = { id, text };
  changed();
  setTimeout(() => {
    if (toast?.id === id) {
      toast = null;
      changed();
    }
  }, 2500);
}

/** Shows whatever is open. Going to another screen closes it. */
export function Dialogs({ step }: { step: string }) {
  useEffect(() => {
    open = open.filter((dialog) => dialog.step === null || dialog.step === step);
    changed();
  }, [step]);
  const dialogs = useSyncExternalStore(subscribe, () => open);
  const line = useSyncExternalStore(subscribe, () => toast);
  return (
    <>
      {dialogs.map((dialog) => <div key={dialog.id}>{dialog.content}</div>)}
      {line && <p key={line.id} className="toast" role="status">{line.text}</p>}
    </>
  );
}

/** Closes with the Escape key and with a tap beside it. */
export function Dialog({ className, label, onClose, besideCloses = true, children }: {
  className: string; label: string; onClose: () => void; besideCloses?: boolean; children: ReactNode;
}) {
  const place = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = place.current!;
    dialog.showModal();
    dialog.focus(); // otherwise the first button looks chosen
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={place} tabIndex={-1} className={className} aria-label={label}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => besideCloses && event.target === place.current && onClose()}>
      <div>{children}</div>
    </dialog>
  );
}
