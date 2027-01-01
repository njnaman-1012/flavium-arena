import {
  createAccount, removeAccount, setAccountActive, setCoachSports, updateAccount, visibleAccounts,
} from '../manage/accounts';
import { setSetting } from '../manage/festival';
import {
  isAdmin, isFaculty, managesAccounts, ROLES, roleLabel, SETTINGS, type Account,
} from '../model/access';
import { ask, choose, showMessage, showToast } from './dialogs';
import {
  attempt, EmailField, online, openForm, PasswordField, Refused, SelectField, SwitchField, TextField,
} from './forms';
import { Cards, Choice, Nothing, Screen, useApp, type AppState } from './parts';
import { useKept } from './router';
import { timestamp } from './syncText';

// Accounts, and what Faculty decides: UsersActivity and SettingsActivity.

const rolesOf = ({ festival, viewer }: AppState) => ROLES.filter((role) =>
  managesAccounts(viewer, role, festival.setting(SETTINGS.coresAppointCrs)));

export function Accounts() {
  const app = useApp();
  const [filter, setFilter] = useKept('filter', '');
  if (!isAdmin(app.viewer)) {
    return <Refused text="Only Faculty and Cores can manage accounts." parent="/more" />;
  }
  const found = visibleAccounts(app.db, app.by).filter((a) => filter === '' || a.role === filter);
  const about = (a: Account) => a.email
    + (a.role === 'CAPTAIN' ? `\nBranch: ${a.branchName}` : '')
    + (a.role === 'COACH' ? `\nSports: ${a.sportNames || 'none assigned yet'}` : '')
    + (a.active ? '' : '\nDeactivated');
  return (
    <Screen title="Accounts and roles" parent="/more" footer={(
      <button type="button" className="button" onClick={() => accountForm(app, null)}>Add account</button>
    )}>
      <p className="body">Tap an account to edit it, reset its password, deactivate it or remove it.</p>
      <Choice label="Which accounts" value={filter} onChange={setFilter}
        options={[['', 'All roles'], ...ROLES.map((role): [string, string] => [role, roleLabel(role)])]} />
      <Cards cards={found.map((a) => ({
        id: a.id, title: a.name, text: about(a), badge: roleLabel(a.role), onClick: () => options(app, a),
      }))} />
      {found.length === 0 && <Nothing />}
    </Screen>
  );
}

function options(app: AppState, who: Account): void {
  const { db, by, cloud } = app;
  if (!rolesOf(app).some((role) => role === who.role)) {
    showMessage('You can see this account but you are not allowed to change it.');
    return;
  }
  choose(who.name, [
    { id: 'edit', label: 'Edit details and role' },
    { id: 'reset', label: 'Send a password-reset email' },
    { id: 'active', label: who.active ? 'Deactivate' : 'Reactivate' },
    { id: 'remove', label: 'Remove account' },
    ...(who.role === 'COACH' ? [{ id: 'sports', label: 'Assign sports' }] : []),
    { id: 'login', label: 'Create the online login' },
  ], (chosen) => {
    switch (chosen) {
      case 'edit':
        accountForm(app, who);
        break;
      case 'reset':
        void online(app, 'Sending the email...', async () => {
          await cloud.session.sendPasswordReset(who.email);
          return true;
        }).then((sent) => sent && showMessage(`A password-reset email was sent to ${who.email}.`));
        break;
      case 'active':
        void ask({ text: `${who.active ? 'Deactivate' : 'Reactivate'} ${who.name}?` }).then((yes) =>
          yes && attempt(app, () => setAccountActive(db, by, who.id, !who.active)));
        break;
      case 'remove':
        void ask({ text: `Remove the account of ${who.name}?` }).then((yes) =>
          yes && attempt(app, () => removeAccount(db, by, who.id)));
        break;
      case 'sports':
        sportsForm(app, who.id, who.name, who.sportIds);
        break;
      case 'login':
        openForm({
          title: `Online login for ${who.name}`, yes: 'Create', first: { password: '' },
          note: `The person signs in with ${who.email} and this password.`,
          fields: ({ password }, set) => (
            <PasswordField label="Password for the online login" placeholder="At least 8 characters" isNew
              value={password} onChange={(value) => set({ password: value })} />
          ),
          save: ({ password }) => createLogin(app, who.email, password, who.id),
        });
    }
  });
}

/** The password goes to Firebase only. It is not kept anywhere. */
async function createLogin(app: AppState, email: string, password: string, id: string): Promise<boolean> {
  const done = await online(app, 'Creating the online login...', async () => {
    await app.cloud.session.createLogin(email, password, id);
    return true;
  });
  if (done) {
    showToast('Online login created');
  }
  return done === true;
}

function accountForm(app: AppState, before: Account | null): void {
  const { db, by, festival } = app;
  const roles = rolesOf(app);
  const branches = festival.branches().filter((b) => b.active);
  openForm({
    title: before ? 'Edit account' : 'Add account',
    first: {
      name: before?.name ?? '', email: before?.email ?? '', password: '', role: before?.role ?? 'ASOO_CORE',
      branchId: branches.find((b) => b.id === before?.branchId)?.id ?? branches[0]?.id ?? '',
    },
    fields: (form, set) => (
      <>
        <TextField label="Full name" placeholder="Enter name" value={form.name}
          onChange={(name) => set({ name })} />
        <EmailField label="Email" value={form.email} onChange={(email) => set({ email })} />
        {!before && (
          <PasswordField label="Password" placeholder="At least 8 characters" isNew value={form.password}
            onChange={(password) => set({ password })} />
        )}
        <SelectField label="Role" value={form.role} options={roles.map((role) => [role, roleLabel(role)])}
          onChange={(role) => set({ role })} />
        {form.role === 'CAPTAIN' && (
          <SelectField label="Branch this Branch CR manages" value={form.branchId}
            options={branches.map((b) => [b.id, b.name])} onChange={(branchId) => set({ branchId })} />
        )}
      </>
    ),
    save: async ({ password, ...form }) => {
      const values = { ...form, branchId: form.role === 'CAPTAIN' ? form.branchId || null : null };
      if (before) {
        return attempt(app, () => updateAccount(db, by, before.id, values));
      }
      let id = '';
      if (!await attempt(app, () => { id = createAccount(db, by, values, password); })) {
        return false;
      }
      // The account exists from here on. Without internet its login is created later.
      await createLogin(app, form.email.trim(), password, id);
      if (form.role === 'COACH') {
        sportsForm(app, id, form.name.trim(), []);
      }
      return true;
    },
  });
}

function sportsForm(app: AppState, id: string, name: string, current: readonly string[]): void {
  const sports = app.festival.sports();
  if (sports.length === 0) {
    showMessage('Add the sports first. A Coach is then assigned to one or more of them.');
    return;
  }
  openForm({
    title: `Sports of ${name}`,
    first: { chosen: current },
    fields: ({ chosen }, set) => sports.map((sport) => (
      <label key={sport.id} className="tick">
        <input type="checkbox" checked={chosen.includes(sport.id)} onChange={(event) => set({
          chosen: event.target.checked ? [...chosen, sport.id] : chosen.filter((other) => other !== sport.id),
        })} />
        {sport.name}
      </label>
    )),
    save: ({ chosen }) => attempt(app, () => setCoachSports(app.db, app.by, id, chosen)),
  });
}

export function Settings() {
  const app = useApp();
  const { db, by, festival } = app;
  if (!isFaculty(app.viewer)) {
    return <Refused text="Only Faculty can open administrative settings." parent="/more" />;
  }
  const change = (name: string) => (on: boolean) => void attempt(app, () => setSetting(db, by, name, on));
  const log = festival.log();
  return (
    <Screen title="Administrative settings" parent="/more">
      <p className="body">Only Faculty can open this screen. These switches decide how much authority a Core
        has.</p>
      <SwitchField label="Cores may finalise results" on={festival.setting(SETTINGS.coresFinalise)}
        onChange={change(SETTINGS.coresFinalise)} hint={'When off, only Faculty can finalise a result or '
          + 'correct a final result. Cores can still enter and update scores.'} />
      <SwitchField label="Cores may appoint Branch CRs" on={festival.setting(SETTINGS.coresAppointCrs)}
        onChange={change(SETTINGS.coresAppointCrs)} hint={'When off, only Faculty can add, change, '
          + 'deactivate or remove Branch CR accounts.'} />
      <h2>Administrative log</h2>
      <p className="body">Account, role and settings changes, newest first. Passwords are never recorded.</p>
      <p className="log">{log.length === 0 ? 'Nothing recorded yet.' : log.map((line) =>
        `${timestamp(line.at)}  ${line.who}\n${line.action}: ${line.detail}`).join('\n\n')}</p>
    </Screen>
  );
}
