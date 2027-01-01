import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from './Icon';

// The pop-ups of the app. One at a time, like on Android.

let open: ReactNode = null;
const listeners = new Set<() => void>();

function show(dialog: ReactNode): void {
  open = dialog;
  listeners.forEach((listener) => listener());
}
const close = () => show(null);

/** A message with one button. */
export function showMessage(text: string): void {
  show(
    <Dialog className="confirm" label={text}>
      <span className="circle" aria-hidden="true"><Icon name="info" /></span>
      <p>{text}</p>
      <button type="button" className="button" onClick={close}>OK</button>
    </Dialog>,
  );
}

/** A list to choose one thing from. */
export function choose(title: string, items: { id: string; label: string }[],
  chosen: (id: string) => void): void {
  show(
    <Dialog className="choose" label={title}>
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => { close(); chosen(item.id); }}>{item.label}</button>
          </li>
        ))}
      </ul>
    </Dialog>,
  );
}

/** Shows whatever is open. Going to another screen closes it. */
export function Dialogs({ step }: { step: string }) {
  useEffect(() => close, [step]);
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => open);
}

/** Closes with the Escape key and with a tap beside it. */
export function Dialog({ className, label, onClose = close, children }: {
  className: string; label: string; onClose?: () => void; children: ReactNode;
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
      onClick={(event) => event.target === place.current && onClose()}>
      <div>{children}</div>
    </dialog>
  );
}
