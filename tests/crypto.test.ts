import { describe, expect, it } from 'vitest';
import {
  decryptBackup,
  decryptRecord,
  derivePasswordKeys,
  encryptBackup,
  encryptRecord,
  generateDataKey,
  generateRecoveryCode,
  makeRecoveryBundle,
  normalizeRecoveryCode,
  unwrapDataKey,
  unwrapWithRecoveryCode,
  wrapDataKey,
  WrongPassphraseError,
} from '../src/lib/crypto';

const FAST = 1000; // iterations for tests only

describe('password keys', () => {
  it('is deterministic per password + email, and email case does not matter', async () => {
    const a = await derivePasswordKeys('correct horse', 'Staffer@House.gov', FAST);
    const b = await derivePasswordKeys('correct horse', ' staffer@house.gov ', FAST);
    expect(a.authPassword).toBe(b.authPassword);
    expect(a.authPassword).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never sends the real password and differs per password', async () => {
    const a = await derivePasswordKeys('correct horse', 'x@y.z', FAST);
    const b = await derivePasswordKeys('correct horsf', 'x@y.z', FAST);
    expect(a.authPassword).not.toContain('correct');
    expect(a.authPassword).not.toBe(b.authPassword);
  });
});

describe('data key wrapping', () => {
  it('round-trips through the password wrap and fails with the wrong password', async () => {
    const dataKey = await generateDataKey();
    const good = await derivePasswordKeys('pw-one', 'a@b.c', FAST);
    const bad = await derivePasswordKeys('pw-two', 'a@b.c', FAST);
    const wrapped = await wrapDataKey(dataKey, good.wrapKey, 'pw');
    const record = await encryptRecord(dataKey, 'contact', 'id1', { name: 'Jane' });

    const unwrapped = await unwrapDataKey(wrapped, good.wrapKey, 'pw');
    expect(await decryptRecord(unwrapped, 'contact', 'id1', record.iv, record.ciphertext)).toEqual({ name: 'Jane' });
    await expect(unwrapDataKey(wrapped, bad.wrapKey, 'pw')).rejects.toThrow();
  });

  it('recovers with the recovery code, typed sloppily', async () => {
    const dataKey = await generateDataKey();
    const bundle = await makeRecoveryBundle(dataKey);
    const record = await encryptRecord(dataKey, 'meeting', 'm1', { place: 'Cafe' });
    const sloppy = bundle.code.toLowerCase().replace(/-/g, ' ');
    const key = await unwrapWithRecoveryCode(sloppy, bundle.salt, bundle.wrapped);
    expect(await decryptRecord(key, 'meeting', 'm1', record.iv, record.ciphertext)).toEqual({ place: 'Cafe' });
    await expect(unwrapWithRecoveryCode(generateRecoveryCode(), bundle.salt, bundle.wrapped)).rejects.toThrow();
  });

  it('a record cannot be moved to another id or kind', async () => {
    const dataKey = await generateDataKey();
    const r = await encryptRecord(dataKey, 'contact', 'id1', { a: 1 });
    await expect(decryptRecord(dataKey, 'contact', 'id2', r.iv, r.ciphertext)).rejects.toThrow();
    await expect(decryptRecord(dataKey, 'meeting', 'id1', r.iv, r.ciphertext)).rejects.toThrow();
  });
});

describe('recovery code format', () => {
  it('is 8 groups of 4 unambiguous characters', () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(normalizeRecoveryCode('ab-cd oi l')).toBe('ABCD011');
  });
});

describe('backup files', () => {
  it('round-trips with the passphrase and rejects a wrong one', async () => {
    const payload = { contacts: [{ name: 'Sen. Staff' }] };
    const file = await encryptBackup(payload, 'my backup phrase', FAST);
    expect(JSON.stringify(file)).not.toContain('Sen. Staff');
    expect(await decryptBackup(file, 'my backup phrase')).toEqual(payload);
    await expect(decryptBackup(file, 'nope')).rejects.toBeInstanceOf(WrongPassphraseError);
  });
});
