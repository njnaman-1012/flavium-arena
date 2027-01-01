import { useEffect, useState } from 'react';
import { problemWithPassword } from '../manage/accounts';
import { audit } from '../manage/common';
import { isAdmin, roleLabel, type Role } from '../model/access';
import { ask, busy, showMessage, showToast } from './dialogs';
import { EmailField, online, openForm, PasswordField } from './forms';
import { Icon, type IconName } from './Icon';
import { Screen, useApp, type AppState } from './parts';
import { go } from './router';

// Logging in and out, and the own password: LoginActivity and BaseActivity.

const ROLES: [Role, IconName, string][] = [
  ['FACULTY', 'shield', 'Super admin of the festival'],
  ['CORE', 'trophy', 'Festival administration'],
  ['ASOO_CORE', 'live', 'Match operations and scoring'],
  ['COACH', 'result', 'The sports assigned to you'],
  ['CAPTAIN', 'users', 'Teams of your own branch'],
];

export function Login() {
  const app = useApp();
  const [role, setRole] = useState<Role | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const isIn = app.viewer !== null;
  useEffect(() => {
    if (isIn && !loggingIn) {
      go('/', true); // somebody is logged in already
    }
  }, [isIn, loggingIn]);
  return role === null ? <Roles choose={setRole} />
    : <Form key={role} role={role} leave={() => setRole(null)} setLoggingIn={setLoggingIn} />;
}

function Roles({ choose }: { choose: (role: Role) => void }) {
  return (
    <Screen title="Organiser login" parent="/">
      <img className="login-logo" src="/icons/icon-192.png" alt="" width="80" height="80" />
      <p className="body">Organisers log in here. Choose the role you were given. Choosing a role does not
        grant it: your account decides what you can do.</p>
      {ROLES.map(([role, icon, text]) => (
        <button key={role} type="button" className="card link" onClick={() => choose(role)}>
          <span className="round big"><Icon name={icon} /></span>
          <span className="about"><strong>{roleLabel(role)} Login</strong><span>{text}</span></span>
          <Icon name="chevron" />
        </button>
      ))}
      <p className="body middle">Just here to follow the festival? You do not need an account. Go back and browse
        freely.</p>
    </Screen>
  );
}

function Form({ role, leave, setLoggingIn }: {
  role: Role; leave: () => void; setLoggingIn: (on: boolean) => void;
}) {
  const app = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = async (takeOver: boolean): Promise<void> => {
    setLoggingIn(true);
    const person = await online(app, 'Signing in...', () =>
      app.cloud.session.signIn(email, password, role, takeOver));
    if (person) {
      setPassword('');
      go('/', true);
      showToast(`Logged in as ${roleLabel(person.role)}`);
      if (app.cloud.session.hasLocked()) {
        askEarlierPassword(app);
      }
    } else if (person === null && await ask({ icon: 'info', danger: false, yes: 'Sign out the other device',
      text: 'This account is signed in on another device. Log out there first, or sign that device out '
        + 'and continue here.' })) {
      await login(true);
      return;
    }
    setLoggingIn(false);
  };
  return (
    <Screen title={`${roleLabel(role)} Login`} parent="/" onBack={leave}>
      <img className="login-logo" src="/icons/icon-192.png" alt="" width="80" height="80" />
      <form noValidate onSubmit={(event) => { event.preventDefault(); void login(false); }}>
        <p className="body">Enter the email and password of your account.</p>
        <EmailField label="Email" value={email} onChange={setEmail} autoComplete="username" />
        <PasswordField label="Password" placeholder="Enter password" value={password} onChange={setPassword} />
        <button type="submit" className="button">Log in</button>
      </form>
      <button type="button" className="text-button" onClick={leave}>Choose a different role</button>
    </Screen>
  );
}

/** Only after a password reset: what was locked at a logout needs the password of that time. */
function askEarlierPassword(app: AppState): void {
  openForm({
    title: 'Changes are waiting',
    note: 'Changes from before you logged out are still on this phone. They are locked with the password '
      + 'you had then. Enter it to send them. They stay here if you cancel.',
    yes: 'Send them',
    first: { password: '' },
    fields: ({ password }, set) => (
      <PasswordField label="Earlier password" placeholder="Enter password" value={password}
        onChange={(next) => set({ password: next })} />
    ),
    save: async ({ password }) => {
      const opened = await online(app, 'Opening...', () => app.cloud.session.takeBack(password));
      if (opened === false) {
        showMessage('This is not the password the changes were locked with.');
      }
      app.cloud.requestSync();
      return opened === true;
    },
  });
}

/** Asks, sends what is waiting, and warns when that does not work. */
export async function logOut({ cloud }: AppState): Promise<void> {
  if (!await ask({ text: 'Are you sure you want to log out?', icon: 'logout', danger: false, yes: 'Log out' })) {
    return;
  }
  const waiting = await busy('Logging out...', () => cloud.session.sendLast());
  if (cloud.session.id() === null) {
    return; // it was ended meanwhile, and a message says why
  }
  if (waiting > 0 && !await ask({ yes: 'Log out', no: 'Stay logged in', icon: 'info',
    text: `${waiting === 1 ? '1 change has' : `${waiting} changes have`} not reached the server yet.\n\n`
      + 'If you log out now, they stay locked on this phone and nobody else can see them. They are sent '
      + 'when you log in here again with the same account.' })) {
    return;
  }
  await busy('Logging out...', () => cloud.session.signOut());
  go('/');
}

export function changePassword(app: AppState): void {
  openForm({
    title: 'Change my password',
    first: { current: '', next: '' },
    fields: ({ current, next }, set) => (
      <>
        <PasswordField label="Current password" placeholder="Enter your current password" value={current}
          onChange={(value) => set({ current: value })} />
        <PasswordField label="New password" placeholder="At least 8 characters, with a letter and a number"
          isNew value={next} onChange={(value) => set({ next: value })} />
      </>
    ),
    save: async ({ current, next }) => {
      const problem = problemWithPassword(next)
        ?? (current === next ? 'The new password must be different.' : null);
      if (problem) {
        showMessage(problem);
        return false;
      }
      const changed = await online(app, 'Changing the password...', async () => {
        await app.cloud.session.changePassword(current, next);
        return true;
      });
      if (!changed) {
        return false;
      }
      if (isAdmin(app.viewer)) { // the server keeps the log of Faculty and Core only
        audit(app.db, app.by, 'PASSWORD_CHANGED', `${app.viewer!.name} changed their own password`);
        app.cloud.requestSync();
      }
      showToast('Password changed');
      return true;
    },
  });
}

