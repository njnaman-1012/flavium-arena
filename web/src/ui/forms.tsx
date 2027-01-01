import { useEffect, useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ConstraintError, NotYetError } from '../data/localDb';
import type { TableName } from '../data/schema';
import { Problem } from '../model/access';
import { ask, busy, Dialog, show, showMessage, showToast } from './dialogs';
import { Icon } from './Icon';
import { useApp, type AppState } from './parts';
import { back } from './router';

// Fields, and what happens when something is saved: the helpers of BaseActivity.java.

/**
 * Makes a change and says why when it is refused. True only once it is on this device: then it
 * can be called saved. It is sent to the server right afterwards.
 */
export async function attempt({ db, cloud }: AppState, work: () => void): Promise<boolean> {
  try {
    work();
    await db.saved();
    cloud.requestSync();
    return true;
  } catch (error) {
    if (error instanceof Problem || error instanceof NotYetError) {
      showMessage(error.message);
    } else if (error instanceof ConstraintError) {
      showMessage('The database could not complete this, and nothing was changed. Close the app and '
        + 'try again.');
    } else {
      throw error;
    }
    return false;
  }
}

/** Something that the server has to answer. Undefined, with a message, when it did not work. */
export async function online<T>({ cloud }: AppState, text: string, work: () => Promise<T>):
Promise<T | undefined> {
  try {
    return await busy(text, work);
  } catch (error) {
    showMessage(cloud.session.explain(error));
    return undefined;
  }
}

/**
 * The record on an edit screen. When another device changes it meanwhile the person is told
 * once, what they typed stays, and they are asked before their version replaces the other one.
 */
export function useRecord(table: TableName, key: string | null):
(save: () => void | Promise<void>) => Promise<void> {
  const { cloud } = useApp();
  const revision = () => (key === null ? 0 : cloud.engine.lastReceived(table, key));
  const [opened] = useState(revision);
  const changed = revision() !== opened;
  useEffect(() => {
    if (changed) {
      showMessage('This record was just changed on another device. What you typed here is kept. Go '
        + 'back without saving to see the new version.');
    }
  }, [changed]);
  return async (save) => {
    if (revision() === opened || await ask({ icon: 'info', yes: 'Save mine',
      text: 'This record was changed on another device after you opened it. Save your version '
        + 'anyway? It replaces the other change.' })) {
      await save();
    }
  };
}

/** Shown to somebody who may not be here, for example after a logout: says so and goes back. */
export function Refused({ text, parent }: { text: string; parent: string }) {
  useEffect(() => {
    showToast(text);
    back(parent);
  }, [text, parent]);
  return null;
}

// ------------------------------------------------------------------ fields

interface FieldProps {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}

function Field({ id, label, hint, children }: {
  id: string; label: string; hint?: string; children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function TextField({ label, hint, value, onChange, lines, ...rest }: FieldProps
  & { lines?: number } & Omit<ComponentProps<'input'>, keyof FieldProps>) {
  const id = useId();
  const common = {
    id, value, placeholder: rest.placeholder, disabled: rest.disabled,
    'aria-describedby': hint && `${id}-hint`,
  };
  return (
    <Field id={id} label={label} hint={hint}>
      {lines ? <textarea {...common} rows={lines} autoCapitalize="words"
        onChange={(event) => onChange(event.target.value)} />
        : <input type="text" autoComplete="off" autoCorrect="off" autoCapitalize="words" {...rest} {...common}
          onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

/** The browser may offer to keep it in the keychain of the phone; the app never stores it. */
export function PasswordField({ isNew, ...rest }: FieldProps & { isNew?: true; placeholder: string }) {
  return <TextField {...rest} type="password" autoCapitalize="none" spellCheck={false}
    autoComplete={isNew ? 'new-password' : 'current-password'} />;
}

export function EmailField(props: FieldProps & { autoComplete?: string }) {
  return <TextField placeholder="Enter email" inputMode="email" autoCapitalize="none" spellCheck={false}
    {...props} />;
}

export function SelectField({ label, hint, value, onChange, options, disabled }: FieldProps & {
  options: readonly (readonly [value: string, text: string])[]; disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint}>
      <span className="choice">
        <select id={id} value={value} disabled={disabled} aria-describedby={hint && `${id}-hint`}
          onChange={(event) => onChange(event.target.value)}>
          {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
        </select>
        <Icon name="chevron_down" />
      </span>
    </Field>
  );
}

export function SwitchField({ label, hint, on, onChange }: {
  label: string; hint?: string; on: boolean; onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="toggle">
        {label}
        <input type="checkbox" role="switch" checked={on} aria-describedby={hint && `${id}-hint`}
          onChange={(event) => onChange(event.target.checked)} />
      </label>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/**
 * The calendar or clock of the phone. The text is drawn by the app, because an iPhone shows an
 * empty one as nothing at all. "other" is a button for what a calendar cannot say.
 */
export function WhenField({ kind, label, placeholder, value, onChange, other }: FieldProps & {
  kind: 'date' | 'time'; placeholder: string; other?: { text: string; value: string };
}) {
  const id = useId();
  const isOther = other !== undefined && value === other.value;
  return (
    <Field id={id} label={label}>
      <div className="when">
        <span className={value ? '' : 'empty'} aria-hidden="true">{value || placeholder}</span>
        <input id={id} type={kind} value={isOther ? '' : value}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker();
            } catch { /* the phone opens it by itself */ }
          }}
          onChange={(event) => onChange(event.target.value)} />
        {other && !isOther && (
          <button type="button" aria-label={`${label}: ${other.text}`} onClick={() => onChange(other.value)}>
            {other.text}
          </button>
        )}
      </div>
    </Field>
  );
}

// ------------------------------------------------------------------ a form in a pop-up

/** "save" returns true when the pop-up can close. */
function FormDialog({ title, note, yes, save, close, children }: {
  title: string; note?: string; yes: string; save: () => Promise<boolean>; close: () => void;
  children: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <Dialog className="ask" label={title} onClose={close} besideCloses={false}>
      <form noValidate onSubmit={(event) => {
        event.preventDefault();
        if (!saving) {
          setSaving(true);
          void save().then((done) => (done ? close() : setSaving(false)));
        }
      }}>
        <h2>{title}</h2>
        {note && <p className="body">{note}</p>}
        {children}
        <div className="answers">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" disabled={saving}>{yes}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Opens a pop-up with fields. What was typed stays there when it is refused. */
export function openForm<T>({ title, note, yes = 'Save', first, fields, save }: {
  title: string; note?: string; yes?: string; first: T;
  fields: (value: T, set: (change: Partial<T>) => void) => ReactNode;
  save: (value: T) => Promise<boolean>;
}): void {
  function Form({ close }: { close: () => void }) {
    const [value, setValue] = useState(first);
    return (
      <FormDialog title={title} note={note} yes={yes} close={close} save={() => save(value)}>
        {fields(value, (change) => setValue((before) => ({ ...before, ...change })))}
      </FormDialog>
    );
  }
  show((close) => <Form close={close} />);
}
