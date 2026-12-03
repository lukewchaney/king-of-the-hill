import { useState, type ReactNode } from 'react';
import { getStaySignedIn } from '../lib/backend';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { Check, ErrorText, Field, PasswordInput, formatDate, passwordProblem, useAction } from '../ui';
import { RecoveryCodeView } from './Auth';
import { ExportPanel, ImportPanel } from './Transfer';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function SettingsPage() {
  const { session, settings, unreadable, demo } = useVault();
  const { error, run } = useAction();

  return (
    <div>
      <h1>Settings</h1>
      <ErrorText error={error} />
      {unreadable > 0 && (
        <p className="notice warn">
          {unreadable} saved item(s) could not be decrypted and are hidden. Please report this to
          lukeprojectinquiries@gmail.com.
        </p>
      )}

      <Section title="Backup and transfer">
        <p className="small muted">
          {settings.lastBackupAt
            ? `Last backup: ${formatDate(settings.lastBackupAt.slice(0, 10))}.`
            : "You haven't downloaded a backup yet."}{' '}
          To move to another device, just sign in there; your data syncs. Backups are for a new account, or in case you
          lose both your password and recovery code.
        </p>
        <ExportPanel />
        <h3>Upload</h3>
        <ImportPanel />
        <Check
          label="Remind me to back up every 3 months"
          checked={settings.backupReminder}
          onChange={(v) => void run(() => vault.saveSettings({ backupReminder: v }))}
        />
      </Section>

      <Section title="Security">
        <p className="small muted">
          Signed in as <strong>{session?.email}</strong>
          {getStaySignedIn() ? ', staying signed in on this device.' : ' for this browser tab only.'}
          {demo && ' (demo mode)'}
        </p>
        <Field label="Lock automatically when idle">
          <select
            value={settings.autoLockMinutes}
            onChange={(e) => void run(() => vault.saveSettings({ autoLockMinutes: Number(e.target.value) }))}
          >
            <option value={0}>Never</option>
            <option value={5}>After 5 minutes</option>
            <option value={15}>After 15 minutes</option>
            <option value={60}>After 1 hour</option>
          </select>
        </Field>
        <div className="actions">
          <button onClick={() => void vault.lock()}>Lock now</button>
          <button onClick={() => void vault.signOut()}>Sign out</button>
        </div>
        <ChangePassword />
        <NewRecoveryCode />
      </Section>

      <Section title="Account">
        <p className="small">
          <a href="#/privacy">Privacy policy and terms</a>
        </p>
        <DeleteAccount />
      </Section>
    </div>
  );
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();

  if (!open) {
    return (
      <div>
        <button onClick={() => (setOpen(true), setDone(false))}>Change password</button>
        {done && <p className="success">Password changed.</p>}
      </div>
    );
  }
  return (
    <form
      className="panel stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const problem = passwordProblem(next, confirm);
        if (problem) return setError(problem);
        const ok = await run(async () => {
          await vault.changePassword(current, next);
          return true;
        });
        if (ok) {
          setOpen(false);
          setDone(true);
          setCurrent('');
          setNext('');
          setConfirm('');
        }
      }}
    >
      <Field label="Current password">
        <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
      </Field>
      <Field label="New password" hint="At least 10 characters. Your recovery code stays the same.">
        <PasswordInput value={next} onChange={setNext} autoComplete="new-password" />
      </Field>
      <Field label="Confirm new password">
        <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
      </Field>
      <ErrorText error={error} />
      <div className="actions">
        <button className="primary" disabled={busy}>
          {busy ? 'Working…' : 'Change password'}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function NewRecoveryCode() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();

  if (code) {
    return (
      <div className="panel">
        <h3>Your new recovery code</h3>
        <RecoveryCodeView
          code={code}
          doneLabel="Done"
          onDone={() => {
            setCode('');
            setOpen(false);
          }}
        />
      </div>
    );
  }
  if (!open) return <button onClick={() => setOpen(true)}>Get a new recovery code</button>;
  return (
    <form
      className="panel stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const c = await run(() => vault.newRecoveryCode(password));
        if (c) {
          setCode(c);
          setPassword('');
        }
      }}
    >
      <p className="small">Use this if you lost your recovery code. Your old code will stop working.</p>
      <Field label="Password">
        <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
      </Field>
      <ErrorText error={error} />
      <div className="actions">
        <button className="primary" disabled={busy}>
          {busy ? 'Working…' : 'Make new code'}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  if (!open)
    return (
      <button className="danger" onClick={() => setOpen(true)}>
        Delete my account
      </button>
    );
  return (
    <form
      className="panel stack"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => vault.deleteAccount(password));
      }}
    >
      <p className="notice warn">
        This permanently deletes your account and everything saved in it. It can't be undone. Download a backup first
        if you might want your contacts later.
      </p>
      <Field label="Password">
        <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
      </Field>
      <ErrorText error={error} />
      <div className="actions">
        <button className="danger" disabled={busy}>
          {busy ? 'Deleting…' : 'Delete everything'}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
