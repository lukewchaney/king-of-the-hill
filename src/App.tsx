import { useEffect, useState } from 'react';
import * as vault from './lib/vault';
import { useVault } from './lib/vault';
import { go, useRoute } from './router';
import { RecoveryCodeScreen, ResetPassword, SignIn, Unlock } from './screens/Auth';
import { BillDetail, BillsList } from './screens/Bills';
import { CoffeeHome, MeetingEdit } from './screens/Coffee';
import { FloorPage } from './screens/Floor';
import { JobsPage } from './screens/Jobs';
import { ContactEdit, ContactsList } from './screens/Contacts';
import { Privacy } from './screens/Privacy';
import { SettingsPage } from './screens/Settings';
import { UpdatesPage } from './screens/Updates';

const TABS = [
  ['updates', 'Updates'],
  ['floor', 'Floor'],
  ['bills', 'Bills'],
  ['jobs', 'Jobs'],
  ['contacts', 'Contacts'],
  ['coffee', 'Coffee'],
  ['settings', 'Settings'],
] as const;

export function App() {
  const v = useVault();
  const route = useRoute();

  if (route[0] === 'privacy') return <Privacy />;
  switch (v.phase) {
    case 'loading':
      return <div className="loading">Loading…</div>;
    case 'signedOut':
      return <SignIn />;
    case 'locked':
      return <Unlock />;
    case 'recovery':
      return <ResetPassword />;
    case 'showRecoveryCode':
      return <RecoveryCodeScreen />;
    case 'ready':
      return <Shell route={route} />;
  }
}

function useAutoLock(minutes: number) {
  useEffect(() => {
    if (!minutes) return;
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void vault.lock(), minutes * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'visibilitychange'];
    events.forEach((e) => addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => removeEventListener(e, reset));
    };
  }, [minutes]);
}

/** The reminder comes back 3 months after the last backup or the last "Dismiss", whichever is later. */
const BACKUP_EVERY_MS = 91 * 86_400_000;

function BackupReminder() {
  const { settings, contacts } = useVault();
  const [hidden, setHidden] = useState(false);
  const last = settings.lastBackupAt ? Date.parse(settings.lastBackupAt) : 0;
  const dismissed = settings.backupDismissedAt ? Date.parse(settings.backupDismissedAt) : 0;
  const due = settings.backupReminder && contacts.length > 0 && Date.now() - Math.max(last, dismissed) > BACKUP_EVERY_MS;
  if (!due || hidden) return null;
  return (
    <div className="banner">
      <span>
        {last ? "It's been over 3 months since your last backup." : "You haven't backed up your contacts yet."}
      </span>
      <span className="actions">
        <button className="primary small" onClick={() => go('settings')}>
          Back up now
        </button>
        <button
          className="small"
          onClick={() => {
            setHidden(true); // saved with your settings, so it stays gone on reload and on your other devices
            void vault.saveSettings({ backupDismissedAt: new Date().toISOString() }).catch(() => setHidden(false));
          }}
        >
          Dismiss
        </button>
      </span>
    </div>
  );
}

function Shell({ route }: { route: string[] }) {
  const { settings, demo } = useVault();
  useAutoLock(settings.autoLockMinutes);
  const [page = 'updates', sub] = route;

  let content;
  if (page === 'contacts') content = sub ? <ContactEdit key={sub} id={sub === 'new' ? null : sub} /> : <ContactsList />;
  else if (page === 'coffee') content = sub ? <MeetingEdit key={sub} id={sub === 'new' ? null : sub} /> : <CoffeeHome />;
  else if (page === 'settings') content = <SettingsPage />;
  else if (page === 'bills') content = sub ? <BillDetail key={sub} id={sub} /> : <BillsList />;
  else if (page === 'floor') content = <FloorPage />;
  else if (page === 'jobs') content = <JobsPage />;
  else if (page === 'updates') content = <UpdatesPage />;
  else content = <ContactsList />;

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#/updates">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
          <span>King of the Hill</span>
        </a>
        {demo && <span className="tag warn">Demo: nothing is saved</span>}
      </header>
      <nav className="tabs" aria-label="Main">
        {TABS.map(([id, label]) => (
          <a key={id} href={`#/${id}`} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <BackupReminder />
      <main className="content">{content}</main>
    </div>
  );
}
