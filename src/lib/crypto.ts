// End-to-end encryption for King of the Hill.
//
// How it fits together:
//   password + email --PBKDF2--> master secret --HKDF--> (1) auth password, sent to Supabase
//                                                       (2) wrapping key, never leaves the device
//   data key (random AES-256) encrypts every contact/meeting/settings record.
//   The data key is stored on the server twice, locked ("wrapped") by:
//     - the wrapping key (normal sign-in), and
//     - a key made from the recovery code (forgotten password).
// Supabase only ever sees the derived auth password, never the real one, so
// even the server cannot derive the wrapping key.

export const KDF_ITERATIONS = 600_000; // OWASP 2023+ guidance for PBKDF2-SHA256
const VERSION = 'koth:v1';

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- byte helpers ----------

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// ---------- password -> auth password + wrapping key ----------

export interface PasswordKeys {
  /** Sent to Supabase instead of the real password. */
  authPassword: string;
  /** Locks/unlocks the data key. Never leaves the device. */
  wrapKey: CryptoKey;
}

export async function derivePasswordKeys(
  password: string,
  email: string,
  iterations = KDF_ITERATIONS,
): Promise<PasswordKeys> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const master = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`${VERSION}:${normalizeEmail(email)}`), iterations },
    base,
    256,
  );
  const hkdf = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const authBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(`${VERSION}:auth`) },
    hkdf,
    256,
  );
  const wrapKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(`${VERSION}:wrap`) },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { authPassword: toHex(new Uint8Array(authBits)), wrapKey };
}

// ---------- recovery code ----------

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U

/** 160 random bits shown as 8 groups of 4 characters, e.g. 7K3M-... */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Accepts the code with or without dashes/spaces and in any case; fixes look-alike letters. */
export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

async function recoveryKey(code: string, saltB64: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizeRecoveryCode(code)), 'HKDF', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: fromBase64(saltB64), info: enc.encode(`${VERSION}:recovery`) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// ---------- data key ----------

export async function generateDataKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

async function seal(key: CryptoKey, plain: Uint8Array<ArrayBuffer>, aad: string): Promise<string> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, plain);
  return toBase64(concat(iv, new Uint8Array(ct)));
}

async function open(key: CryptoKey, sealed: string, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = fromBase64(sealed);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(aad) },
    key,
    bytes.slice(12),
  );
  return new Uint8Array(pt);
}

export async function wrapDataKey(dataKey: CryptoKey, wrappingKey: CryptoKey, purpose: 'pw' | 'recovery') {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', dataKey));
  try {
    return await seal(wrappingKey, raw, `${VERSION}:datakey:${purpose}`);
  } finally {
    raw.fill(0);
  }
}

/** Unwrap the data key. `extractable` is needed only to re-wrap it (password change, new recovery code). */
export async function unwrapDataKey(
  sealed: string,
  wrappingKey: CryptoKey,
  purpose: 'pw' | 'recovery',
  extractable = false,
): Promise<CryptoKey> {
  const raw = await open(wrappingKey, sealed, `${VERSION}:datakey:${purpose}`);
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', extractable, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}

export interface RecoveryBundle {
  code: string;
  salt: string;
  wrapped: string;
}

export async function makeRecoveryBundle(dataKey: CryptoKey): Promise<RecoveryBundle> {
  const code = generateRecoveryCode();
  const salt = toBase64(randomBytes(16));
  const wrapped = await wrapDataKey(dataKey, await recoveryKey(code, salt), 'recovery');
  return { code, salt, wrapped };
}

export async function unwrapWithRecoveryCode(
  code: string,
  salt: string,
  wrapped: string,
  extractable = false,
): Promise<CryptoKey> {
  return unwrapDataKey(wrapped, await recoveryKey(code, salt), 'recovery', extractable);
}

// ---------- records ----------

/** Encrypt one record. The id and kind are bound in, so blobs can't be swapped between rows. */
export async function encryptRecord(dataKey: CryptoKey, kind: string, id: string, value: unknown) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(`${VERSION}:${kind}:${id}`) },
    dataKey,
    enc.encode(JSON.stringify(value)),
  );
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ct)) };
}

export async function decryptRecord<T>(
  dataKey: CryptoKey,
  kind: string,
  id: string,
  iv: string,
  ciphertext: string,
): Promise<T> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv), additionalData: enc.encode(`${VERSION}:${kind}:${id}`) },
    dataKey,
    fromBase64(ciphertext),
  );
  return JSON.parse(dec.decode(pt)) as T;
}

// ---------- backup files (own passphrase, independent of any account) ----------

export interface EncryptedBackupFile {
  app: 'king-of-the-hill';
  format: 'encrypted-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  data: string;
}

async function passphraseKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackup(
  payload: unknown,
  passphrase: string,
  iterations = KDF_ITERATIONS,
): Promise<EncryptedBackupFile> {
  const salt = randomBytes(16);
  const key = await passphraseKey(passphrase, salt, iterations);
  const data = await seal(key, enc.encode(JSON.stringify(payload)), `${VERSION}:backup`);
  return {
    app: 'king-of-the-hill',
    format: 'encrypted-backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    data,
  };
}

export function isEncryptedBackup(x: unknown): x is EncryptedBackupFile {
  const f = x as EncryptedBackupFile;
  return !!f && f.app === 'king-of-the-hill' && f.format === 'encrypted-backup' && f.version === 1;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase, or the file is damaged.');
  }
}

export async function decryptBackup<T>(file: EncryptedBackupFile, passphrase: string): Promise<T> {
  const key = await passphraseKey(passphrase, fromBase64(file.salt), file.iterations);
  try {
    return JSON.parse(dec.decode(await open(key, file.data, `${VERSION}:backup`))) as T;
  } catch {
    throw new WrongPassphraseError();
  }
}

/** Copy a key into a non-extractable one, so scripts can use it but never read it out. */
export async function toNonExtractable(key: CryptoKey): Promise<CryptoKey> {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}
