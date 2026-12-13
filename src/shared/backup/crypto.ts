// Encryption for cloud backups. Everything leaves the computer encrypted with one random data
// key (AES-256-GCM, a fresh nonce per object, the object's name as associated data, so an
// object can't be passed off under another name). The data key is stored in the destination
// wrapped twice, in keys.json: by a key derived from the user's passphrase (scrypt) and by a
// recovery key shown once. Either unwraps it on another computer; neither is ever stored.
// Server-only in practice (node:crypto), but without other side effects, so it's unit-tested.

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { ok, err, type Result } from '$shared/utils/result';

const MAGIC = Buffer.from('RMB1');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** Recovery keys: 20 random bytes as 32 characters of Crockford base32, in groups of four. */
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RECOVERY_BYTES = 20;

/** The shortest passphrase setup accepts. */
export const MIN_PASSPHRASE = 10;

export interface ScryptParams {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

/** 2^17 × 8 × 128 bytes = 128 MB and about half a second: slow to guess, fine once per restore. */
export const DEFAULT_SCRYPT: ScryptParams = { N: 2 ** 17, r: 8, p: 1 };

/** keys.json at the root of a destination. Not secret: each wrap needs the passphrase or the recovery key. */
export interface KeyFile {
  readonly version: 1;
  readonly createdAt: string;
  /** HMAC of a fixed label under the data key, so a computer can tell it holds the right key without unwrapping. */
  readonly keyId: string;
  readonly passphrase: { readonly salt: string; readonly scrypt: ScryptParams; readonly wrapped: string };
  readonly recovery: { readonly wrapped: string };
}

export interface NewKeys {
  readonly dataKey: Buffer;
  readonly recoveryKey: string;
  readonly keyFile: KeyFile;
}

export type Unlock = { readonly passphrase: string } | { readonly recoveryKey: string };

const scrypt = (secret: string, salt: Buffer, params: ScryptParams): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scryptCallback(secret.normalize('NFC'), salt, KEY_BYTES, { ...params, maxmem: 256 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key));
  });

const subkey = (key: Buffer, info: string): Buffer => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), info, KEY_BYTES));

/** Encrypts `plain` under `key`, bound to `name`: RMB1 · nonce · ciphertext · tag. */
export const seal = (key: Buffer, name: string, plain: Uint8Array): Buffer => {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', subkey(key, 'remry-backup-objects'), nonce);
  cipher.setAAD(Buffer.from(name, 'utf8'));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, body, cipher.getAuthTag()]);
};

/** The plain bytes, or an error when the key is wrong, the name differs or the bytes were changed. */
export const open = (key: Buffer, name: string, sealed: Uint8Array): Result<Buffer> => {
  const bytes = Buffer.from(sealed);
  if (bytes.length < MAGIC.length + NONCE_BYTES + TAG_BYTES || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    return err(new Error(`${name} isn't a Remry backup file.`));
  }
  const nonce = bytes.subarray(MAGIC.length, MAGIC.length + NONCE_BYTES);
  const tag = bytes.subarray(bytes.length - TAG_BYTES);
  const body = bytes.subarray(MAGIC.length + NONCE_BYTES, bytes.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv('aes-256-gcm', subkey(key, 'remry-backup-objects'), nonce);
    decipher.setAAD(Buffer.from(name, 'utf8'));
    decipher.setAuthTag(tag);
    return ok(Buffer.concat([decipher.update(body), decipher.final()]));
  } catch {
    return err(new Error(`${name} couldn't be decrypted: it was changed, or it was made with another key.`));
  }
};

/** A name that hides what it names (a file's contents, a notebook id), stable under one data key. */
export const blindName = (key: Buffer, label: string, value: Uint8Array | string): string =>
  createHmac('sha256', subkey(key, 'remry-backup-names')).update(label).update('\0').update(value).digest('hex');

export const keyIdOf = (dataKey: Buffer): string => blindName(dataKey, 'key-id', 'remry').slice(0, 16);

const wrap = (kek: Buffer, dataKey: Buffer): string => seal(kek, 'data-key', dataKey).toString('base64');

const unwrap = (kek: Buffer, wrapped: string): Result<Buffer> => open(kek, 'data-key', Buffer.from(wrapped, 'base64'));

const toBase32 = (bytes: Buffer): string => {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += RECOVERY_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += RECOVERY_ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

/** Reads a typed recovery key: any case, spaces and dashes ignored, O read as 0 and I or L as 1. Null when it can't be one. */
export const parseRecoveryKey = (typed: string): Buffer | null => {
  const clean = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== Math.ceil((RECOVERY_BYTES * 8) / 5)) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const digit = RECOVERY_ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = ((value << 5) | digit) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return out.length === RECOVERY_BYTES ? Buffer.from(out) : null;
};

export const formatRecoveryKey = (bytes: Buffer): string => toBase32(bytes).match(/.{1,4}/g)?.join('-') ?? '';

const recoveryKek = (recovery: Buffer): Buffer => subkey(recovery, 'remry-backup-recovery');

/** A new data key, a new recovery key and the keys.json that holds both wraps. */
export const createKeys = async (passphrase: string, now: Date, params: ScryptParams = DEFAULT_SCRYPT): Promise<NewKeys> => {
  const dataKey = randomBytes(KEY_BYTES);
  const recovery = randomBytes(RECOVERY_BYTES);
  const salt = randomBytes(16);
  const kek = await scrypt(passphrase, salt, params);
  return {
    dataKey,
    recoveryKey: formatRecoveryKey(recovery),
    keyFile: {
      version: 1,
      createdAt: now.toISOString(),
      keyId: keyIdOf(dataKey),
      passphrase: { salt: salt.toString('base64'), scrypt: params, wrapped: wrap(kek, dataKey) },
      recovery: { wrapped: wrap(recoveryKek(recovery), dataKey) }
    }
  };
};

/** The data key from keys.json, with the passphrase or the recovery key. */
export const unlockKeys = async (keyFile: KeyFile, secret: Unlock): Promise<Result<Buffer>> => {
  let unwrapped: Result<Buffer>;
  if ('recoveryKey' in secret) {
    const recovery = parseRecoveryKey(secret.recoveryKey);
    if (!recovery) return err(new Error('That isn\'t a recovery key: it has 32 letters and digits, in groups of four.'));
    unwrapped = unwrap(recoveryKek(recovery), keyFile.recovery.wrapped);
    if (!unwrapped.ok) return err(new Error('That recovery key doesn\'t open these backups.'));
  } else {
    const kek = await scrypt(secret.passphrase, Buffer.from(keyFile.passphrase.salt, 'base64'), keyFile.passphrase.scrypt);
    unwrapped = unwrap(kek, keyFile.passphrase.wrapped);
    if (!unwrapped.ok) return err(new Error('That passphrase doesn\'t open these backups. Check it, or use the recovery key.'));
  }
  return keyIdOf(unwrapped.value) === keyFile.keyId ? unwrapped : err(new Error('keys.json is damaged: its key id doesn\'t match.'));
};

/** keys.json with a new passphrase, for the same data key. The recovery key is unchanged. */
export const rewrapPassphrase = async (keyFile: KeyFile, dataKey: Buffer, passphrase: string, params: ScryptParams = DEFAULT_SCRYPT): Promise<KeyFile> => {
  const salt = randomBytes(16);
  const kek = await scrypt(passphrase, salt, params);
  return { ...keyFile, passphrase: { salt: salt.toString('base64'), scrypt: params, wrapped: wrap(kek, dataKey) } };
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** keys.json's text, checked, or an error saying what's wrong. */
export const parseKeyFile = (text: string): Result<KeyFile> => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return err(new Error('keys.json isn\'t JSON.'));
  }
  if (!isRecord(data) || data['version'] !== 1 || typeof data['keyId'] !== 'string') {
    return err(new Error('keys.json isn\'t a Remry key file this version can read.'));
  }
  const passphrase = data['passphrase'];
  const recovery = data['recovery'];
  if (!isRecord(passphrase) || typeof passphrase['salt'] !== 'string' || typeof passphrase['wrapped'] !== 'string' || !isRecord(passphrase['scrypt'])
    || !isRecord(recovery) || typeof recovery['wrapped'] !== 'string') {
    return err(new Error('keys.json is missing its wrapped keys.'));
  }
  const params = passphrase['scrypt'];
  const n = Number(params['N']);
  const r = Number(params['r']);
  const p = Number(params['p']);
  if (![n, r, p].every(Number.isInteger) || n < 2 ** 14 || n > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) {
    return err(new Error('keys.json has scrypt settings this version won\'t use.'));
  }
  return ok(data as unknown as KeyFile);
};
