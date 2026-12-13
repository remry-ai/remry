// Where cloud backups go: a store of named objects. Names are relative (keys.json,
// objects/<hash>, snapshots/<notebook>/<id>.db); a target adds its own prefix or folder.
// Each call returns a Result, so a network or disk failure says what happened.

import type { Result } from '$shared/utils/result';

export interface RemoteObject {
  readonly name: string;
  readonly size: number;
  /** When it was written, where the store says (used to spare objects an upload in progress just wrote). */
  readonly modifiedAt: Date | null;
}

export interface BackupTarget {
  /** Where it is, for messages: "the folder /Volumes/Backup/Remry", "the bucket my-backups". */
  readonly label: string;
  readonly put: (name: string, bytes: Uint8Array) => Promise<Result<void>>;
  /** The object's bytes, or null when there's no such object. */
  readonly get: (name: string) => Promise<Result<Buffer | null>>;
  /** Every object whose name starts with `prefix`. */
  readonly list: (prefix: string) => Promise<Result<readonly RemoteObject[]>>;
  /** Removes these objects; a missing one is no error. */
  readonly remove: (names: readonly string[]) => Promise<Result<void>>;
}

/** Object names are made by Remry, but a destination is never trusted with a path outside it. */
export const isSafeObjectName = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*\/?$/.test(name) && !name.split('/').includes('..');

/** Bytes as a fetch body (Remry's bytes always sit in an ArrayBuffer, never a shared one). */
export const asBody = (bytes: Uint8Array): Uint8Array<ArrayBuffer> =>
  new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
