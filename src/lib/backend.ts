// The only place that talks to the server. Two versions:
//  - SupabaseBackend: the real thing.
//  - DemoBackend: keeps everything in this browser tab's memory, so the app can
//    be tried before Supabase is set up (and for testing). Gone on refresh.
// Both only ever receive encrypted data.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface KeyRow {
  wrapped_key_pw: string;
  wrapped_key_recovery: string;
  recovery_salt: string;
  kdf_iterations: number;
}

export type ItemKind = 'contact' | 'meeting' | 'settings';

export interface ItemRow {
  id: string;
  kind: ItemKind;
  ciphertext: string;
  iv: string;
}

export interface SessionInfo {
  userId: string;
  email: string;
}

export type AuthEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'PASSWORD_RECOVERY';

export interface Backend {
  readonly demo: boolean;
  getSession(): Promise<SessionInfo | null>;
  onAuthEvent(cb: (event: AuthEvent, session: SessionInfo | null) => void): () => void;
  /** Returns true when the user must confirm their email before signing in. */
  signUp(email: string, authPassword: string): Promise<boolean>;
  signIn(email: string, authPassword: string): Promise<SessionInfo>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updatePassword(authPassword: string): Promise<void>;
  getKeys(): Promise<KeyRow | null>;
  putKeys(row: KeyRow): Promise<void>;
  listItems(): Promise<ItemRow[]>;
  upsertItems(rows: ItemRow[]): Promise<void>;
  deleteItems(ids: string[]): Promise<void>;
  deleteAllItems(): Promise<void>;
  deleteAccount(): Promise<void>;
}

/** True when the page was opened from a password-reset email (read before Supabase clears the URL). */
export const openedFromRecoveryLink = typeof location !== "undefined" && /type=recovery/.test(location.hash);

// ---------- "stay signed in" ----------

const STAY_KEY = 'koth.staySignedIn';

export function getStaySignedIn(): boolean {
  try {
    return localStorage.getItem(STAY_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStaySignedIn(on: boolean) {
  try {
    if (on) localStorage.setItem(STAY_KEY, '1');
    else localStorage.removeItem(STAY_KEY);
  } catch {
    /* private mode: falls back to this tab only */
  }
}

/** Session token goes to localStorage only when "stay signed in" is ticked; otherwise this tab only. */
const sessionStore = {
  getItem: (k: string) => {
    try {
      return sessionStorage.getItem(k) ?? localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => {
    try {
      if (getStaySignedIn()) {
        localStorage.setItem(k, v);
        sessionStorage.removeItem(k);
      } else {
        sessionStorage.setItem(k, v);
        localStorage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
  },
  removeItem: (k: string) => {
    try {
      sessionStorage.removeItem(k);
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

// ---------- Supabase ----------

function friendly(e: { message?: string } | null): Error {
  const m = e?.message ?? 'Something went wrong.';
  if (/invalid login credentials/i.test(m)) return new Error('Wrong email or password.');
  if (/email not confirmed/i.test(m)) return new Error('Please confirm your email first (check your inbox).');
  if (/already registered/i.test(m)) return new Error('An account with this email already exists. Try signing in.');
  if (/rate limit|too many/i.test(m)) return new Error('Too many attempts. Please wait a few minutes and try again.');
  if (/failed to fetch|network/i.test(m)) return new Error('Could not reach the server. Check your connection.');
  return new Error(m);
}

class SupabaseBackend implements Backend {
  readonly demo = false;
  private sb: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, {
      auth: {
        storage: sessionStore,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // implicit flow: the password-reset link works even if opened on another device
        flowType: 'implicit',
      },
    });
  }

  private toInfo(s: { user: { id: string; email?: string } } | null): SessionInfo | null {
    return s ? { userId: s.user.id, email: s.user.email ?? '' } : null;
  }

  async getSession() {
    const { data } = await this.sb.auth.getSession();
    return this.toInfo(data.session);
  }

  onAuthEvent(cb: (event: AuthEvent, session: SessionInfo | null) => void) {
    const { data } = this.sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'PASSWORD_RECOVERY') {
        // Run outside the auth lock (Supabase recommends not awaiting inside this callback).
        setTimeout(() => cb(event, this.toInfo(session)), 0);
      }
    });
    return () => data.subscription.unsubscribe();
  }

  async signUp(email: string, authPassword: string) {
    const { data, error } = await this.sb.auth.signUp({
      email,
      password: authPassword,
      options: { emailRedirectTo: location.origin + location.pathname },
    });
    if (error) throw friendly(error);
    // Supabase returns a user with no identities when the email is already taken.
    if (data.user && data.user.identities?.length === 0) {
      throw new Error('An account with this email already exists. Try signing in.');
    }
    return !data.session;
  }

  async signIn(email: string, authPassword: string) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password: authPassword });
    if (error) throw friendly(error);
    return this.toInfo(data.session)!;
  }

  async signOut() {
    await this.sb.auth.signOut({ scope: 'local' });
  }

  async sendPasswordReset(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin + location.pathname,
    });
    if (error) throw friendly(error);
  }

  async updatePassword(authPassword: string) {
    const { error } = await this.sb.auth.updateUser({ password: authPassword });
    if (error) throw friendly(error);
  }

  private async uid() {
    const s = await this.getSession();
    if (!s) throw new Error('Not signed in.');
    return s.userId;
  }

  async getKeys() {
    const { data, error } = await this.sb
      .from('user_keys')
      .select('wrapped_key_pw, wrapped_key_recovery, recovery_salt, kdf_iterations')
      .maybeSingle();
    if (error) throw friendly(error);
    return data as KeyRow | null;
  }

  async putKeys(row: KeyRow) {
    const { error } = await this.sb
      .from('user_keys')
      .upsert({ ...row, user_id: await this.uid(), updated_at: new Date().toISOString() });
    if (error) throw friendly(error);
  }

  async listItems() {
    const out: ItemRow[] = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await this.sb
        .from('vault_items')
        .select('id, kind, ciphertext, iv')
        .order('id')
        .range(from, from + page - 1);
      if (error) throw friendly(error);
      out.push(...(data as ItemRow[]));
      if (data.length < page) return out;
    }
  }

  async upsertItems(rows: ItemRow[]) {
    const now = new Date().toISOString();
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200).map((r) => ({ ...r, updated_at: now }));
      const { error } = await this.sb.from('vault_items').upsert(chunk);
      if (error) throw friendly(error);
    }
  }

  async deleteItems(ids: string[]) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await this.sb.from('vault_items').delete().in('id', ids.slice(i, i + 200));
      if (error) throw friendly(error);
    }
  }

  async deleteAllItems() {
    const { error } = await this.sb.from('vault_items').delete().eq('user_id', await this.uid());
    if (error) throw friendly(error);
  }

  async deleteAccount() {
    const { error } = await this.sb.rpc('delete_my_account');
    if (error) throw friendly(error);
    await this.signOut();
  }
}

// ---------- Demo (this tab's memory only) ----------

class DemoBackend implements Backend {
  readonly demo = true;
  private users = new Map<string, { id: string; authPassword: string; keys: KeyRow | null; items: Map<string, ItemRow> }>();
  private current: string | null = null;
  private listeners = new Set<(e: AuthEvent, s: SessionInfo | null) => void>();

  private user() {
    const u = this.current ? this.users.get(this.current) : undefined;
    if (!u) throw new Error('Not signed in.');
    return u;
  }
  private info(): SessionInfo | null {
    return this.current ? { userId: this.users.get(this.current)!.id, email: this.current } : null;
  }
  private emit(e: AuthEvent) {
    const s = this.info();
    this.listeners.forEach((cb) => setTimeout(() => cb(e, s), 0));
  }

  async getSession() {
    return this.info();
  }
  onAuthEvent(cb: (e: AuthEvent, s: SessionInfo | null) => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  async signUp(email: string, authPassword: string) {
    if (this.users.has(email)) throw new Error('An account with this email already exists. Try signing in.');
    this.users.set(email, { id: crypto.randomUUID(), authPassword, keys: null, items: new Map() });
    return true; // pretend an email confirmation was sent; demo accounts can sign in right away
  }
  async signIn(email: string, authPassword: string) {
    const u = this.users.get(email);
    if (!u || u.authPassword !== authPassword) throw new Error('Wrong email or password.');
    this.current = email;
    this.emit('SIGNED_IN');
    return this.info()!;
  }
  async signOut() {
    this.current = null;
    this.emit('SIGNED_OUT');
  }
  async sendPasswordReset(email: string) {
    // Demo: act as if the user clicked the emailed link straight away.
    if (this.users.has(email)) {
      this.current = email;
      this.emit('PASSWORD_RECOVERY');
    }
  }
  async updatePassword(authPassword: string) {
    this.user().authPassword = authPassword;
  }
  async getKeys() {
    return this.user().keys;
  }
  async putKeys(row: KeyRow) {
    this.user().keys = { ...row };
  }
  async listItems() {
    return [...this.user().items.values()];
  }
  async upsertItems(rows: ItemRow[]) {
    const items = this.user().items;
    rows.forEach((r) => items.set(r.id, { ...r }));
  }
  async deleteItems(ids: string[]) {
    const items = this.user().items;
    ids.forEach((id) => items.delete(id));
  }
  async deleteAllItems() {
    this.user().items.clear();
  }
  async deleteAccount() {
    this.users.delete(this.current!);
    await this.signOut();
  }
}

// ---------- pick one ----------

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const backend: Backend =
  url && anonKey && !url.includes('YOUR-PROJECT') ? new SupabaseBackend(url, anonKey) : new DemoBackend();
