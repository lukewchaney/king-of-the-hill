// App state: who is signed in, whether the data is unlocked, and the decrypted
// contacts/meetings/settings. Everything is encrypted before it reaches `backend`.

import { useSyncExternalStore } from 'react';
import { backend, openedFromRecoveryLink, setStaySignedIn, getStaySignedIn, type ItemKind, type ItemRow, type KeyRow, type SessionInfo } from './backend';
import {
  KDF_ITERATIONS,
  decryptRecord,
  derivePasswordKeys,
  encryptRecord,
  generateDataKey,
  makeRecoveryBundle,
  toNonExtractable,
  unwrapDataKey,
  unwrapWithRecoveryCode,
  wrapDataKey,
} from './crypto';
import { keystore } from './keystore';
import {
  DEFAULT_SETTINGS,
  nowIso,
  sanitizeContact,
  sanitizeMeeting,
  today,
  type Contact,
  type Meeting,
  type Settings,
} from './models';
import { planImport, type DuplicateMode, type ImportPlan } from './transfer';

export type Phase =
  | 'loading'
  | 'signedOut'
  | 'locked' // signed in, but the password is needed to unlock the data
  | 'recovery' // opened a password-reset link
  | 'showRecoveryCode' // brand-new key: show the recovery code once
  | 'ready';

export interface VaultState {
  phase: Phase;
  demo: boolean;
  session: SessionInfo | null;
  contacts: Contact[];
  meetings: Meeting[];
  settings: Settings;
  /** Shown once on the recovery code screen, then cleared. */
  recoveryCode: string | null;
  /** Records that could not be decrypted (should be 0). */
  unreadable: number;
}

const initial: VaultState = {
  phase: 'loading',
  demo: backend.demo,
  session: null,
  contacts: [],
  meetings: [],
  settings: DEFAULT_SETTINGS,
  recoveryCode: null,
  unreadable: 0,
};

let state: VaultState = initial;
let dataKey: CryptoKey | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<VaultState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useVault(): VaultState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function getVault() {
  return state;
}

// ---------- helpers ----------

class WrongPasswordError extends Error {
  constructor() {
    super('Wrong password.');
  }
}

function requireKey(): CryptoKey {
  if (!dataKey) throw new Error('Locked. Please sign in again.');
  return dataKey;
}

async function encryptRow(kind: ItemKind, id: string, value: unknown): Promise<ItemRow> {
  return { id, kind, ...(await encryptRecord(requireKey(), kind, id, value)) };
}

function byName(a: Contact, b: Contact) {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

async function loadData() {
  const key = requireKey();
  const rows = await backend.listItems();
  const contacts: Contact[] = [];
  const meetings: Meeting[] = [];
  let settings = DEFAULT_SETTINGS;
  let unreadable = 0;
  for (const r of rows) {
    try {
      const v = await decryptRecord<unknown>(key, r.kind, r.id, r.iv, r.ciphertext);
      if (r.kind === 'contact') contacts.push(sanitizeContact({ ...(v as Contact), id: r.id }));
      else if (r.kind === 'meeting') {
        const m = sanitizeMeeting({ ...(v as Meeting), id: r.id });
        if (m) meetings.push(m);
      } else settings = { ...DEFAULT_SETTINGS, ...(v as Settings) };
    } catch {
      unreadable++;
    }
  }
  contacts.sort(byName);
  set({ contacts, meetings, settings, unreadable });
}

/** Unlock with the data key: remember it if "stay signed in", then load. */
async function activate(key: CryptoKey, session: SessionInfo, phase: Phase = 'ready', recoveryCode: string | null = null) {
  dataKey = key;
  if (getStaySignedIn()) await keystore.put(session.userId, key);
  else await keystore.clear();
  await loadData();
  set({ session, phase, recoveryCode });
}

/** First sign-in on a new account: make the data key and recovery code. */
async function createKeys(wrapKey: CryptoKey, session: SessionInfo) {
  const fresh = await generateDataKey();
  const bundle = await makeRecoveryBundle(fresh);
  const row: KeyRow = {
    wrapped_key_pw: await wrapDataKey(fresh, wrapKey, 'pw'),
    wrapped_key_recovery: bundle.wrapped,
    recovery_salt: bundle.salt,
    kdf_iterations: KDF_ITERATIONS,
  };
  await backend.putKeys(row);
  await activate(await toNonExtractable(fresh), session, 'showRecoveryCode', bundle.code);
}

async function unlockWithWrapKey(wrapKey: CryptoKey, session: SessionInfo) {
  const keys = await backend.getKeys();
  if (!keys) return createKeys(wrapKey, session);
  let key: CryptoKey;
  try {
    key = await unwrapDataKey(keys.wrapped_key_pw, wrapKey, 'pw');
  } catch {
    throw new WrongPasswordError();
  }
  await activate(key, session);
}

/** Re-check the password and get an extractable copy of the data key (for re-wrapping). */
async function verifyPassword(password: string) {
  const session = state.session;
  if (!session) throw new Error('Not signed in.');
  const keys = await backend.getKeys();
  if (!keys) throw new Error('Your account is not set up yet.');
  const pk = await derivePasswordKeys(password, session.email, keys.kdf_iterations);
  try {
    return { keys, session, key: await unwrapDataKey(keys.wrapped_key_pw, pk.wrapKey, 'pw', true) };
  } catch {
    throw new WrongPasswordError();
  }
}

function clearData() {
  dataKey = null;
  set({ contacts: [], meetings: [], settings: DEFAULT_SETTINGS, recoveryCode: null, unreadable: 0 });
}

// ---------- start-up and auth events ----------

let recoveryPending = openedFromRecoveryLink;

export async function init() {
  backend.onAuthEvent((event, session) => {
    if (event === 'SIGNED_OUT') {
      clearData();
      void keystore.clear();
      set({ phase: 'signedOut', session: null });
    } else if (event === 'PASSWORD_RECOVERY') {
      recoveryPending = true;
      clearData();
      set({ phase: 'recovery', session });
    } else if (event === 'SIGNED_IN' && state.phase === 'signedOut' && session) {
      // e.g. opened the "confirm your email" link: ask for the password to unlock
      set({ phase: recoveryPending ? 'recovery' : 'locked', session });
    }
  });

  try {
    const session = await backend.getSession();
    if (!session) return set({ phase: 'signedOut' });
    if (recoveryPending) return set({ phase: 'recovery', session });
    const remembered = await keystore.get(session.userId);
    if (remembered) {
      try {
        dataKey = remembered;
        await loadData();
        return set({ phase: 'ready', session });
      } catch {
        dataKey = null;
      }
    }
    set({ phase: 'locked', session });
  } catch {
    set({ phase: 'signedOut' });
  }
}

// ---------- auth actions ----------

/** Returns 'confirmEmail' when the user must click the link in their inbox first. */
export async function signUp(email: string, password: string, stay: boolean): Promise<'confirmEmail' | 'done'> {
  setStaySignedIn(stay);
  const pk = await derivePasswordKeys(password, email);
  const needsConfirm = await backend.signUp(email.trim(), pk.authPassword);
  if (needsConfirm) return 'confirmEmail';
  const session = await backend.signIn(email.trim(), pk.authPassword);
  set({ phase: 'loading', session });
  await createKeys(pk.wrapKey, session);
  return 'done';
}

export async function signIn(email: string, password: string, stay: boolean) {
  setStaySignedIn(stay);
  const pk = await derivePasswordKeys(password, email);
  // Errors here (wrong password, offline) leave the sign-in form on screen to show them.
  const session = await backend.signIn(email.trim(), pk.authPassword);
  // Set before the SIGNED_IN event handler runs, so it doesn't switch to the unlock screen.
  set({ phase: 'loading', session });
  try {
    await unlockWithWrapKey(pk.wrapKey, session);
  } catch (e) {
    set({ phase: 'locked' });
    throw e;
  }
}

/** Signed in but locked (after a refresh, auto-lock or email confirmation). */
export async function unlock(password: string) {
  const session = state.session;
  if (!session) throw new Error('Not signed in.');
  const keys = await backend.getKeys();
  const pk = await derivePasswordKeys(password, session.email, keys?.kdf_iterations ?? KDF_ITERATIONS);
  if (!keys) {
    // Brand-new account (just confirmed the email). Check the password with the
    // server first, so the data key isn't locked with a mistyped password.
    try {
      await backend.signIn(session.email, pk.authPassword);
    } catch {
      throw new WrongPasswordError();
    }
    return createKeys(pk.wrapKey, session);
  }
  await unlockWithWrapKey(pk.wrapKey, session);
}

export function finishRecoveryCodeScreen() {
  set({ phase: 'ready', recoveryCode: null });
}

export async function sendPasswordReset(email: string) {
  await backend.sendPasswordReset(email.trim());
}

/**
 * After clicking the reset link. With the recovery code the data is kept;
 * without it (startFresh) everything saved is deleted and a new key is made.
 */
export async function resetPassword(newPassword: string, recoveryCode: string | null) {
  const session = state.session;
  if (!session) throw new Error('The reset link has expired. Please request a new one.');
  const keys = await backend.getKeys();
  const pk = await derivePasswordKeys(newPassword, session.email);

  if (keys && recoveryCode) {
    let key: CryptoKey;
    try {
      key = await unwrapWithRecoveryCode(recoveryCode, keys.recovery_salt, keys.wrapped_key_recovery, true);
    } catch {
      throw new Error("That recovery code doesn't match this account.");
    }
    await backend.updatePassword(pk.authPassword);
    await backend.putKeys({ ...keys, wrapped_key_pw: await wrapDataKey(key, pk.wrapKey, 'pw'), kdf_iterations: KDF_ITERATIONS });
    recoveryPending = false;
    return activate(await toNonExtractable(key), session);
  }

  await backend.updatePassword(pk.authPassword);
  if (keys) await backend.deleteAllItems(); // can't be read any more without the code
  recoveryPending = false;
  await createKeys(pk.wrapKey, session);
}

export async function changePassword(current: string, next: string) {
  const { keys, key } = await verifyPassword(current);
  const pk = await derivePasswordKeys(next, state.session!.email);
  await backend.updatePassword(pk.authPassword);
  await backend.putKeys({ ...keys, wrapped_key_pw: await wrapDataKey(key, pk.wrapKey, 'pw'), kdf_iterations: KDF_ITERATIONS });
}

/** Replaces the recovery code (the old one stops working). Returns the new code. */
export async function newRecoveryCode(password: string): Promise<string> {
  const { keys, key } = await verifyPassword(password);
  const bundle = await makeRecoveryBundle(key);
  await backend.putKeys({ ...keys, wrapped_key_recovery: bundle.wrapped, recovery_salt: bundle.salt });
  return bundle.code;
}

export async function lock() {
  clearData();
  await keystore.clear();
  if (state.session) set({ phase: 'locked' });
}

export async function signOut() {
  clearData();
  await keystore.clear();
  await backend.signOut();
  set({ phase: 'signedOut', session: null });
}

export async function deleteAccount(password: string) {
  await verifyPassword(password);
  await backend.deleteAccount();
  clearData();
  await keystore.clear();
  set({ phase: 'signedOut', session: null });
}

// ---------- data actions ----------

export async function saveContact(c: Contact) {
  const contact = sanitizeContact({ ...c, updatedAt: nowIso() });
  await backend.upsertItems([await encryptRow('contact', contact.id, contact)]);
  const rest = state.contacts.filter((x) => x.id !== contact.id);
  set({ contacts: [...rest, contact].sort(byName) });
  return contact;
}

export async function deleteContact(id: string) {
  const meetingIds = state.meetings.filter((m) => m.contactId === id).map((m) => m.id);
  await backend.deleteItems([id, ...meetingIds]);
  set({
    contacts: state.contacts.filter((c) => c.id !== id),
    meetings: state.meetings.filter((m) => m.contactId !== id),
  });
}

export async function saveMeeting(m: Meeting) {
  const meeting = sanitizeMeeting({ ...m, updatedAt: nowIso() });
  if (!meeting) throw new Error('A coffee needs a contact and a date.');
  await backend.upsertItems([await encryptRow('meeting', meeting.id, meeting)]);
  set({ meetings: [...state.meetings.filter((x) => x.id !== meeting.id), meeting] });
}

export async function deleteMeeting(id: string) {
  await backend.deleteItems([id]);
  set({ meetings: state.meetings.filter((m) => m.id !== id) });
}

/** Mark a coffee as done: also updates the contact's "had coffee" and last coffee date. */
export async function completeMeeting(m: Meeting) {
  await saveMeeting({ ...m, done: true });
  const c = state.contacts.find((x) => x.id === m.contactId);
  if (c) {
    await saveContact({
      ...c,
      hadCoffee: true,
      reachedOut: true,
      lastCoffee: m.date > c.lastCoffee ? m.date : c.lastCoffee,
    });
  }
}

export async function ignoreSuggestion(contactId: string) {
  const c = state.contacts.find((x) => x.id === contactId);
  if (c) await saveContact({ ...c, coffeeIgnoredOn: today() });
}

export async function saveSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  const id = state.session!.userId; // one settings record per user
  await backend.upsertItems([await encryptRow('settings', id, settings)]);
  set({ settings });
}

// ---------- import / export ----------

export interface BackupPayload {
  app: 'king-of-the-hill';
  exportedAt: string;
  contacts: Contact[];
  meetings: Meeting[];
}

export function backupPayload(): BackupPayload {
  return { app: 'king-of-the-hill', exportedAt: nowIso(), contacts: state.contacts, meetings: state.meetings };
}

export async function markBackedUp() {
  await saveSettings({ lastBackupAt: nowIso() });
}

export function previewImport(incoming: Contact[], mode: DuplicateMode): ImportPlan {
  return planImport(state.contacts, incoming, mode);
}

/** Saves an import plan, plus (for backups) meetings, re-pointed at the right contacts. */
export async function applyImport(plan: ImportPlan, meetings: Meeting[] = []) {
  const rows: ItemRow[] = [];
  for (const c of plan.toSave) rows.push(await encryptRow('contact', c.id, c));
  const existingMeetingIds = new Set(state.meetings.map((m) => m.id));
  const newMeetings: Meeting[] = [];
  for (const raw of meetings) {
    const contactId = plan.idMap.get(raw.contactId);
    const m = contactId ? sanitizeMeeting({ ...raw, contactId }) : null;
    if (!m || existingMeetingIds.has(m.id)) continue;
    newMeetings.push(m);
    rows.push(await encryptRow('meeting', m.id, m));
  }
  await backend.upsertItems(rows);
  const saved = new Map(plan.toSave.map((c) => [c.id, c]));
  set({
    contacts: [...state.contacts.filter((c) => !saved.has(c.id)), ...plan.toSave].sort(byName),
    meetings: [...state.meetings, ...newMeetings],
  });
  return { meetingsAdded: newMeetings.length };
}
