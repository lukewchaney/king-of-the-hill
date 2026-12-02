import { useState, type FormEvent, type ReactNode } from 'react';
import { getStaySignedIn } from '../lib/backend';
import * as vault from '../lib/vault';
import { useVault } from '../lib/vault';
import { Check, ErrorText, Field, PasswordInput, passwordProblem, useAction } from '../ui';

function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  const { demo } = useVault();
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={48} height={48} />
          <span>King of the Hill</span>
        </div>
        {demo && (
          <p className="notice">
            <strong>Demo mode.</strong> No server is connected yet, so accounts and data only last until you close or
            refresh this tab.
          </p>
        )}
        <h1>{title}</h1>
        {children}
        <p className="auth-footer">
          <a href="#/privacy">Privacy policy</a>
        </p>
      </div>
    </main>
  );
}

const WORKING = 'Working... (securing your data can take a few seconds)';

export function SignIn() {
  const [mode, setMode] = useState<'signIn' | 'signUp' | 'forgot'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [stay, setStay] = useState(getStaySignedIn());
  const [message, setMessage] = useState('');
  const { busy, error, setError, run } = useAction();
  const { demo } = useVault();

  function switchTo(m: typeof mode) {
    setMode(m);
    setError('');
    setMessage('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'forgot') {
      const ok = await run(async () => {
        await vault.sendPasswordReset(email);
        return true;
      });
      if (ok) setMessage('If an account exists for that email, a reset link is on its way.');
      return;
    }
    if (mode === 'signUp') {
      const problem = passwordProblem(password, confirm);
      if (problem) return setError(problem);
      const result = await run(() => vault.signUp(email, password, stay));
      if (result === 'confirmEmail') {
        setMessage(
          demo
            ? 'Demo account created. Sign in below (no email is sent in demo mode).'
            : 'Almost done: we sent you an email. Click the link in it, then sign in here.',
        );
        setMode('signIn');
        setPassword('');
        setConfirm('');
      }
      return;
    }
    await run(() => vault.signIn(email, password, stay));
  }

  const title = mode === 'signUp' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Sign in';

  return (
    <AuthFrame title={title}>
      <form onSubmit={submit} className="stack">
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </Field>

        {mode !== 'forgot' && (
          <Field label="Password" hint={mode === 'signUp' ? 'At least 10 characters.' : undefined}>
            <PasswordInput
              value={password}
              onChange={setPassword}
              autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            />
          </Field>
        )}
        {mode === 'signUp' && (
          <Field label="Confirm password">
            <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
          </Field>
        )}
        {mode !== 'forgot' && <Check label="Stay signed in on this device" checked={stay} onChange={setStay} />}

        {mode === 'signUp' && (
          <p className="small muted">
            Your contacts and notes are encrypted on your device before they are saved, so nobody else, including us,
            can read them. Please read the <a href="#/privacy">privacy policy</a>. By creating an account you agree to
            it.
          </p>
        )}
        {mode === 'forgot' && (
          <p className="small muted">
            We'll email you a link to set a new password. To keep your saved contacts you'll also need your recovery
            code.
          </p>
        )}

        <ErrorText error={error} />
        {message && <p className="success">{message}</p>}

        <button className="primary" disabled={busy}>
          {busy ? WORKING : mode === 'signUp' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
        </button>
      </form>

      <div className="auth-links">
        {mode === 'signIn' && (
          <>
            <button className="link" onClick={() => switchTo('forgot')}>
              Forgot password?
            </button>
            <button className="link" onClick={() => switchTo('signUp')}>
              New here? Create an account
            </button>
          </>
        )}
        {mode !== 'signIn' && (
          <button className="link" onClick={() => switchTo('signIn')}>
            Back to sign in
          </button>
        )}
      </div>
    </AuthFrame>
  );
}

/** Signed in, but the data is locked (refresh without "stay signed in", auto-lock, or just confirmed email). */
export function Unlock() {
  const { session } = useVault();
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  return (
    <AuthFrame title="Unlock">
      <p className="muted">
        Enter the password for <strong>{session?.email}</strong> to unlock your data.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => vault.unlock(password));
        }}
      >
        <Field label="Password">
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
        </Field>
        <ErrorText error={error} />
        <button className="primary" disabled={busy}>
          {busy ? WORKING : 'Unlock'}
        </button>
      </form>
      <div className="auth-links">
        <button className="link" onClick={() => void vault.signOut()}>
          Sign out / use another account
        </button>
      </div>
    </AuthFrame>
  );
}

/** Opened from the password-reset email. */
export function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [noCode, setNoCode] = useState(false);
  const [sure, setSure] = useState(false);
  const { busy, error, setError, run } = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, confirm);
    if (problem) return setError(problem);
    if (!noCode && !code.trim()) return setError('Enter your recovery code, or tick "I don\'t have it".');
    if (noCode && !sure) return setError('Please confirm that your saved data will be deleted.');
    await run(() => vault.resetPassword(password, noCode ? null : code));
  }

  return (
    <AuthFrame title="Set a new password">
      <form onSubmit={submit} className="stack">
        <Field label="New password" hint="At least 10 characters.">
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
        </Field>
        <Field label="Confirm new password">
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Field>

        {!noCode && (
          <Field label="Recovery code" hint="The code you saved when you created your account, e.g. 7K3M-…">
            <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        )}
        <Check label="I don't have my recovery code" checked={noCode} onChange={setNoCode} />
        {noCode && (
          <div className="notice warn">
            <p>
              Without the recovery code, your saved contacts and coffees <strong>cannot be unlocked</strong> by anyone.
              Your account will start empty. If you have a backup file, you can upload it afterwards in Settings.
            </p>
            <Check label="I understand: delete my saved data and start fresh" checked={sure} onChange={setSure} />
          </div>
        )}
        <ErrorText error={error} />
        <button className="primary" disabled={busy}>
          {busy ? WORKING : 'Save new password'}
        </button>
      </form>
      <div className="auth-links">
        <button className="link" onClick={() => void vault.signOut()}>
          Cancel
        </button>
      </div>
    </AuthFrame>
  );
}

export function RecoveryCodeView({ code, onDone, doneLabel }: { code: string; onDone: () => void; doneLabel: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack">
      <p>
        This code is the <strong>only way</strong> to get your data back if you forget your password. Nobody can
        reset it for you. Write it down or save it in a password manager.
      </p>
      <p className="recovery-code" aria-label="Recovery code">
        {code}
      </p>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => setCopied(true));
        }}
      >
        {copied ? 'Copied' : 'Copy code'}
      </button>
      <Check label="I have saved my recovery code somewhere safe" checked={saved} onChange={setSaved} />
      <button className="primary" disabled={!saved} onClick={onDone}>
        {doneLabel}
      </button>
    </div>
  );
}

export function RecoveryCodeScreen() {
  const { recoveryCode } = useVault();
  return (
    <AuthFrame title="Save your recovery code">
      <RecoveryCodeView code={recoveryCode ?? ''} onDone={vault.finishRecoveryCodeScreen} doneLabel="Continue" />
    </AuthFrame>
  );
}
