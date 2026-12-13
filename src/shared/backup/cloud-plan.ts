// Cloud backup layout and planning, pure. In a destination:
//   keys.json                               the wrapped data key (crypto.ts)
//   objects/<blind hash>                    each file's contents, encrypted, stored once
//   snapshots/<blind notebook>/<id>.db      a snapshot's database, gzipped and encrypted
//   snapshots/<blind notebook>/<id>.manifest  its manifest, encrypted, written last
// A snapshot counts once its manifest is there, so an upload cut short is simply redone.
// Names are blinded with the data key (blindName), so the destination doesn't learn a
// notebook's id or which files it holds. A notebook's folder is blinded from this computer's
// id and the notebook's, so two computers backing up to one place never mix their notebooks
// (every fresh install's first notebook is called `notebook`).

import type { NotebookInfo } from '$shared/types/notebook';
import type { SnapshotManifest } from './snapshots.server';
import { parseSnapshotId, REMOTE_RETENTION, selectSnapshotsToKeep, type RetentionPolicy } from './retention';
import type { RemoteObject } from './targets/target';

export const KEYS_OBJECT = 'keys.json';
export const OBJECTS_PREFIX = 'objects/';
export const SNAPSHOTS_PREFIX = 'snapshots/';

/** Objects nothing refers to are removed only after this long, so a computer mid-upload doesn't lose its new files. */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

/** What a snapshot's .manifest object holds, decrypted. */
export interface RemoteManifest {
  readonly version: 1;
  /** The computer that took it: its random id and its name, for choosing what to restore. */
  readonly computer: { readonly id: string; readonly name: string };
  readonly notebook: NotebookInfo;
  readonly snapshot: SnapshotManifest;
  /** Each file's path in the notebook's files folder → its object's hash. */
  readonly objects: Readonly<Record<string, string>>;
}

export const objectName = (hash: string): string => `${OBJECTS_PREFIX}${hash}`;
export const notebookPrefix = (folder: string): string => `${SNAPSHOTS_PREFIX}${folder}/`;
export const databaseName = (folder: string, id: string): string => `${notebookPrefix(folder)}${id}.db`;
export const manifestName = (folder: string, id: string): string => `${notebookPrefix(folder)}${id}.manifest`;

/** Complete snapshots under `snapshots/`, by notebook folder: ids with both a database and a manifest, newest first. */
export const remoteSnapshots = (objects: readonly RemoteObject[]): ReadonlyMap<string, readonly string[]> => {
  const parts = new Map<string, Map<string, Set<string>>>();
  for (const o of objects) {
    const m = /^snapshots\/([0-9a-f]+)\/([^/]+)\.(db|manifest)$/.exec(o.name);
    if (!m || parseSnapshotId(m[2] ?? '') === null) continue;
    const [, folder = '', id = '', kind = ''] = m;
    const ids = parts.get(folder) ?? new Map<string, Set<string>>();
    ids.set(id, (ids.get(id) ?? new Set()).add(kind));
    parts.set(folder, ids);
  }
  const out = new Map<string, readonly string[]>();
  for (const [folder, ids] of parts) {
    const complete = [...ids].filter(([, kinds]) => kinds.has('db') && kinds.has('manifest')).map(([id]) => id);
    if (complete.length) out.set(folder, complete.sort().reverse());
  }
  return out;
};

/** Leftovers of uploads cut short: a database or manifest without its partner, older than the grace period. */
export const incompleteSnapshotObjects = (objects: readonly RemoteObject[], now: Date, graceMs = ORPHAN_GRACE_MS): readonly string[] => {
  const complete = remoteSnapshots(objects);
  return objects
    .filter((o) => {
      const m = /^snapshots\/([0-9a-f]+)\/([^/]+)\.(db|manifest)$/.exec(o.name);
      if (!m) return false;
      if (complete.get(m[1] ?? '')?.includes(m[2] ?? '')) return false;
      return o.modifiedAt !== null && now.getTime() - o.modifiedAt.getTime() > graceMs;
    })
    .map((o) => o.name);
};

/** Snapshot ids the destination no longer keeps under remote retention. */
export const snapshotsToPrune = (ids: readonly string[], now: Date, policy: RetentionPolicy = REMOTE_RETENTION): readonly string[] => {
  const keep = selectSnapshotsToKeep(ids, now, policy);
  return ids.filter((id) => parseSnapshotId(id) !== null && !keep.has(id));
};

/** Whether this computer's newest snapshot still needs uploading. */
export const needsUpload = (latestLocal: string | null, remoteIds: readonly string[]): boolean =>
  latestLocal !== null && !remoteIds.includes(latestLocal);

/** File objects no kept manifest refers to, past the grace period. */
export const orphanObjects = (
  objects: readonly RemoteObject[],
  referenced: ReadonlySet<string>,
  now: Date,
  graceMs = ORPHAN_GRACE_MS
): readonly string[] =>
  objects
    .filter((o) => o.name.startsWith(OBJECTS_PREFIX) && !referenced.has(o.name.slice(OBJECTS_PREFIX.length)))
    .filter((o) => o.modifiedAt !== null && now.getTime() - o.modifiedAt.getTime() > graceMs)
    .map((o) => o.name);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A decrypted manifest's JSON, checked enough to restore from. Null when it isn't one. */
export const parseRemoteManifest = (text: string): RemoteManifest | null => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data['version'] !== 1) return null;
  const notebook = data['notebook'];
  const snapshot = data['snapshot'];
  const objects = data['objects'];
  const computer = data['computer'];
  if (!isRecord(computer) || typeof computer['id'] !== 'string' || typeof computer['name'] !== 'string') return null;
  if (!isRecord(notebook) || typeof notebook['id'] !== 'string' || typeof notebook['name'] !== 'string') return null;
  if (!isRecord(snapshot) || typeof snapshot['id'] !== 'string' || !Array.isArray(snapshot['files']) || typeof snapshot['dbSha256'] !== 'string') return null;
  if (!isRecord(objects) || !Object.values(objects).every((v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v))) return null;
  return data as unknown as RemoteManifest;
};

/** A file path from a manifest, safe to write under a notebook's files folder. */
export const isSafeFilePath = (path: string): boolean =>
  path.length > 0 && !path.startsWith('/') && !path.includes('\\') && !path.split('/').some((p) => p === '' || p === '.' || p === '..');
