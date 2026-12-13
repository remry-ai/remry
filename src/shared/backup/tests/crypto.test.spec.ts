import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  blindName, createKeys, formatRecoveryKey, open, parseKeyFile, parseRecoveryKey, rewrapPassphrase, seal, unlockKeys
} from '../crypto';

// Cheap scrypt settings for tests; real keys use DEFAULT_SCRYPT.
const FAST = { N: 2 ** 14, r: 8, p: 1 };
const now = new Date('2026-12-01T00:00:00Z');

describe('seal and open', () => {
  const key = randomBytes(32);

  it('round-trips bytes under the same name', () => {
    const sealed = seal(key, 'objects/abc', Buffer.from('hello'));
    expect(sealed.includes(Buffer.from('hello'))).toBe(false);
    const opened = open(key, 'objects/abc', sealed);
    expect(opened.ok && opened.value.toString()).toBe('hello');
  });

  it('refuses another name, another key, or changed bytes', () => {
    const sealed = seal(key, 'a', Buffer.from('hello'));
    expect(open(key, 'b', sealed).ok).toBe(false);
    expect(open(randomBytes(32), 'a', sealed).ok).toBe(false);
    const changed = Buffer.from(sealed);
    changed.writeUInt8((changed.readUInt8(changed.length - 20) ^ 1), changed.length - 20);
    expect(open(key, 'a', changed).ok).toBe(false);
    expect(open(key, 'a', Buffer.from('not a backup')).ok).toBe(false);
  });

  it('uses a fresh nonce each time', () => {
    expect(seal(key, 'a', Buffer.from('x')).equals(seal(key, 'a', Buffer.from('x')))).toBe(false);
  });
});

describe('blindName', () => {
  it('is stable under one key and differs under another', () => {
    const key = randomBytes(32);
    expect(blindName(key, 'file', 'x')).toBe(blindName(key, 'file', 'x'));
    expect(blindName(key, 'file', 'x')).not.toBe(blindName(key, 'notebook', 'x'));
    expect(blindName(randomBytes(32), 'file', 'x')).not.toBe(blindName(key, 'file', 'x'));
    expect(blindName(key, 'file', 'x')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('recovery keys', () => {
  it('formats 20 bytes as eight groups of four and reads them back, forgiving case and look-alikes', () => {
    const bytes = randomBytes(20);
    const text = formatRecoveryKey(bytes);
    expect(text).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    expect(parseRecoveryKey(text)?.equals(bytes)).toBe(true);
    expect(parseRecoveryKey(text.toLowerCase().replace(/-/g, ' '))?.equals(bytes)).toBe(true);
    expect(parseRecoveryKey(text.replace(/0/g, 'O').replace(/1/g, 'l'))?.equals(bytes)).toBe(true);
    expect(parseRecoveryKey('too short')).toBeNull();
  });
});

describe('keys', () => {
  it('unlocks the data key with the passphrase or the recovery key, and nothing else', async () => {
    const keys = await createKeys('correct horse battery', now, FAST);
    const parsed = parseKeyFile(JSON.stringify(keys.keyFile));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const byPassphrase = await unlockKeys(parsed.value, { passphrase: 'correct horse battery' });
    expect(byPassphrase.ok && byPassphrase.value.equals(keys.dataKey)).toBe(true);
    const byRecovery = await unlockKeys(parsed.value, { recoveryKey: keys.recoveryKey });
    expect(byRecovery.ok && byRecovery.value.equals(keys.dataKey)).toBe(true);

    const wrong = await unlockKeys(parsed.value, { passphrase: 'wrong horse battery' });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.message).toContain('recovery key');
    const otherRecovery = await unlockKeys(parsed.value, { recoveryKey: formatRecoveryKey(randomBytes(20)) });
    expect(otherRecovery.ok).toBe(false);
  });

  it('never stores the data key, the passphrase or the recovery key in keys.json', async () => {
    const keys = await createKeys('correct horse battery', now, FAST);
    const text = JSON.stringify(keys.keyFile);
    expect(text).not.toContain(keys.dataKey.toString('base64'));
    expect(text).not.toContain(keys.dataKey.toString('hex'));
    expect(text).not.toContain('correct horse battery');
    expect(text).not.toContain(keys.recoveryKey);
  });

  it('changes the passphrase and keeps the recovery key', async () => {
    const keys = await createKeys('first passphrase', now, FAST);
    const next = await rewrapPassphrase(keys.keyFile, keys.dataKey, 'second passphrase', FAST);
    expect((await unlockKeys(next, { passphrase: 'first passphrase' })).ok).toBe(false);
    expect((await unlockKeys(next, { passphrase: 'second passphrase' })).ok).toBe(true);
    expect((await unlockKeys(next, { recoveryKey: keys.recoveryKey })).ok).toBe(true);
  });

  it('refuses a key file it can\'t use', () => {
    expect(parseKeyFile('nope').ok).toBe(false);
    expect(parseKeyFile('{"version":2}').ok).toBe(false);
    const huge = { version: 1, keyId: 'x', passphrase: { salt: '', wrapped: '', scrypt: { N: 2 ** 30, r: 8, p: 1 } }, recovery: { wrapped: '' } };
    expect(parseKeyFile(JSON.stringify(huge)).ok).toBe(false);
  });
});
