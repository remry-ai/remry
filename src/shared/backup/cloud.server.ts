// Cloud backups: copies of this computer's snapshots in a destination of the user's choosing
// (Remry's hosted backups, their own S3 bucket, or a folder), encrypted before they leave.
// Opt-in: nothing is sent until the user sets a destination up. The hourly schedule uploads
// each notebook's newest snapshot after taking it (scripts/backup/schedule.ts), under the
// backup lock. Layout and planning: cloud-plan.ts; encryption: crypto.ts.

import { createClient } from '@libsql/client';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip as gunzipCallback, gzip as gzipCallback } from 'node:zlib';
import { getNotebookStore, readNotebooks } from '$shared/notebooks/current.server';
import { currentLicense } from '$shared/license/store.server';
import { readRootSettings } from '$shared/settings/server/root-settings.server';
import { settings } from '$shared/settings/server/index.server';
import { backupsDir, databasePath, filesDir, notebookDir } from '$shared/settings/server/paths';
import { isProActive, lockedMessage } from '$shared/types/license';
import { NOTEBOOK_PROFILES, type NotebookInfo } from '$shared/types/notebook';
import type { CloudBackupStatus, CloudDestinationSummary, CloudDownload, CloudNotebookSummary } from '$shared/types/cloud-backup';
import { ok, err, type Result } from '$shared/utils/result';
import { blindName, createKeys, keyIdOf, MIN_PASSPHRASE, open, parseKeyFile, rewrapPassphrase, seal, unlockKeys, type Unlock } from './crypto';
import {
  databaseName, incompleteSnapshotObjects, isSafeFilePath, KEYS_OBJECT, manifestName, needsUpload, notebookPrefix,
  objectName, OBJECTS_PREFIX, orphanObjects, parseRemoteManifest, remoteSnapshots, SNAPSHOTS_PREFIX, snapshotsToPrune,
  type RemoteManifest
} from './cloud-plan';
import { newComputerId, readCloudSettings, recordCloudRun, writeCloudSettings, type CloudBackupSettings, type CloudDestination } from './cloud-config.server';
import { parseSnapshotId } from './retention';
import { createSnapshot } from './snapshot.server';
import { listSnapshots, SNAPSHOT_DATABASE, type Snapshot, type SnapshotManifest } from './snapshots.server';
import { folderTarget } from './targets/folder.server';
import { hostedTarget } from './targets/hosted.server';
import { s3Target } from './targets/s3.server';
import type { BackupTarget } from './targets/target';

const gzip = promisify(gzipCallback);
const gunzip = promisify(gunzipCallback);

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const licenseKey = async (): Promise<string> => {
  const key = (await readRootSettings(settings))['licenseKey'];
  return typeof key === 'string' ? key : '';
};

/** The target for a destination. Hosted backups send the license key with each request. */
export const openTarget = async (destination: CloudDestination, fetcher: typeof fetch = fetch): Promise<BackupTarget> => {
  if (destination.kind === 'folder') return folderTarget(destination.path);
  if (destination.kind === 's3') return s3Target(destination, fetcher);
  return hostedTarget(await licenseKey(), fetcher);
};

/** Pure. Where backups go, without any secret. */
export const summarizeDestination = (d: CloudDestination): CloudDestinationSummary => {
  if (d.kind === 'folder') return { kind: 'folder', label: `the folder ${d.path}`, path: d.path };
  if (d.kind === 's3') return { kind: 's3', label: `the bucket ${d.bucket}`, endpoint: d.endpoint, bucket: d.bucket, prefix: d.prefix };
  return { kind: 'hosted', label: 'Remry\'s hosted backups' };
};

/** Why uploads are paused, or null: hosted backups need an active Remry Pro license. */
const pausedReason = async (d: CloudDestination): Promise<string | null> => {
  if (d.kind !== 'hosted') return null;
  const license = await currentLicense();
  return isProActive(license) ? null : lockedMessage('cloud-backup', license);
};

export const cloudStatus = async (): Promise<CloudBackupStatus> => {
  const config = await readCloudSettings();
  if (!config) return { configured: false, destination: null, since: null, lastRun: null, paused: null };
  return {
    configured: true,
    destination: summarizeDestination(config.destination),
    since: config.since,
    lastRun: config.lastRun ?? null,
    paused: await pausedReason(config.destination)
  };
};

const notebookFolder = (key: Buffer, computerId: string, notebook: string): string =>
  blindName(key, 'notebook', `${computerId}/${notebook}`).slice(0, 32);

const readKeyFile = async (target: BackupTarget) => {
  const got = await target.get(KEYS_OBJECT);
  if (!got.ok) return got;
  if (!got.value) return ok(null);
  const parsed = parseKeyFile(got.value.toString('utf8'));
  return parsed.ok ? ok(parsed.value) : err(new Error(`${target.label} has a keys.json Remry can't use: ${parsed.error.message}`));
};

export interface ConnectInput {
  readonly destination: CloudDestination;
  /** Sets up new backups, or opens existing ones. */
  readonly passphrase?: string;
  /** Opens existing backups instead of the passphrase. */
  readonly recoveryKey?: string;
}

export interface ConnectOutcome {
  /** True when this set up new backups there; false when it joined backups already there. */
  readonly created: boolean;
  /** Shown once, only when created. */
  readonly recoveryKey: string | null;
  readonly status: CloudBackupStatus;
}

/**
 * Starts backing up to a destination. Where there are no Remry backups yet it makes new keys
 * (passphrase needed) and returns the recovery key, once; where there are, it opens them with
 * the passphrase or the recovery key, so a new computer can restore and carry on.
 */
export const connectCloud = async (input: ConnectInput, now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<Result<ConnectOutcome>> => {
  const paused = await pausedReason(input.destination);
  if (paused && input.destination.kind === 'hosted') return err(new Error(paused));
  const target = await openTarget(input.destination, fetcher);
  const existing = await readKeyFile(target);
  if (!existing.ok) return existing;

  let dataKey: Buffer;
  let recoveryKey: string | null = null;
  if (existing.value) {
    const secret: Unlock | null = input.recoveryKey?.trim()
      ? { recoveryKey: input.recoveryKey }
      : input.passphrase ? { passphrase: input.passphrase } : null;
    if (!secret) return err(new Error(`${target.label} already has Remry backups. Give their passphrase, or the recovery key, to use them.`));
    const unlocked = await unlockKeys(existing.value, secret);
    if (!unlocked.ok) return unlocked;
    dataKey = unlocked.value;
  } else {
    if (!input.passphrase || input.passphrase.length < MIN_PASSPHRASE) {
      return err(new Error(`Choose a passphrase of at least ${MIN_PASSPHRASE} characters. You'll need it, or the recovery key, to restore on another computer.`));
    }
    const keys = await createKeys(input.passphrase, now);
    const put = await target.put(KEYS_OBJECT, Buffer.from(`${JSON.stringify(keys.keyFile, null, 2)}\n`));
    if (!put.ok) return put;
    dataKey = keys.dataKey;
    recoveryKey = keys.recoveryKey;
  }

  const config: CloudBackupSettings = {
    destination: input.destination,
    dataKey: dataKey.toString('base64'),
    keyId: keyIdOf(dataKey),
    computerId: newComputerId(),
    since: now.toISOString()
  };
  await writeCloudSettings(config);
  return ok({ created: recoveryKey !== null, recoveryKey, status: await cloudStatus() });
};

/** Stops backing up there. What's already there stays; the passphrase or recovery key still opens it. */
export const disconnectCloud = async (): Promise<Result<CloudBackupStatus>> => {
  await writeCloudSettings(null);
  return ok(await cloudStatus());
};

const configured = async (): Promise<Result<{ readonly config: CloudBackupSettings; readonly key: Buffer; readonly target: BackupTarget }>> => {
  const config = await readCloudSettings();
  if (!config) return err(new Error('Cloud backups aren\'t set up on this computer. Set them up on the app\'s Backups page.'));
  return ok({ config, key: Buffer.from(config.dataKey, 'base64'), target: await openTarget(config.destination) });
};

/** A new passphrase for the backups. The recovery key stays the same. */
export const changePassphrase = async (passphrase: string): Promise<Result<CloudBackupStatus>> => {
  if (passphrase.length < MIN_PASSPHRASE) return err(new Error(`Choose a passphrase of at least ${MIN_PASSPHRASE} characters.`));
  const setup = await configured();
  if (!setup.ok) return setup;
  const { key, target, config } = setup.value;
  const current = await readKeyFile(target);
  if (!current.ok) return current;
  if (!current.value || current.value.keyId !== config.keyId) {
    return err(new Error(`${target.label} no longer holds this computer's backup keys. Set cloud backups up again.`));
  }
  const put = await target.put(KEYS_OBJECT, Buffer.from(`${JSON.stringify(await rewrapPassphrase(current.value, key, passphrase), null, 2)}\n`));
  return put.ok ? ok(await cloudStatus()) : put;
};

// File hashes are cached per notebook, so an hourly upload reads only files that changed.
interface HashCache {
  readonly keyId: string;
  readonly files: Readonly<Record<string, { readonly size: number; readonly mtimeMs: number; readonly hash: string }>>;
}

const hashCachePath = (notebook: string): string => join(backupsDir(settings, notebook), '.cloud-hashes.json');

const readHashCache = async (notebook: string, keyId: string): Promise<Record<string, HashCache['files'][string]>> => {
  try {
    const data = JSON.parse(await readFile(hashCachePath(notebook), 'utf8')) as HashCache;
    return data.keyId === keyId && data.files ? { ...data.files } : {};
  } catch {
    return {};
  }
};

const uploadSnapshot = async (
  target: BackupTarget,
  key: Buffer,
  config: CloudBackupSettings,
  notebook: NotebookInfo,
  snapshot: Snapshot,
  folder: string,
  stored: Set<string>
): Promise<Result<number>> => {
  const cache = await readHashCache(notebook.id, config.keyId);
  const objects: Record<string, string> = {};
  let sent = 0;
  for (const f of snapshot.manifest.files) {
    const cached = cache[f.path];
    let hash = cached && cached.size === f.size && cached.mtimeMs === f.mtimeMs ? cached.hash : null;
    let bytes: Buffer | null = null;
    if (!hash) {
      bytes = await readFile(join(snapshot.path, 'files', f.path));
      hash = blindName(key, 'file', bytes);
      cache[f.path] = { size: f.size, mtimeMs: f.mtimeMs, hash };
    }
    objects[f.path] = hash;
    if (stored.has(hash)) continue;
    bytes ??= await readFile(join(snapshot.path, 'files', f.path));
    const put = await target.put(objectName(hash), seal(key, objectName(hash), bytes));
    if (!put.ok) return put;
    stored.add(hash);
    sent += 1;
  }
  const kept = Object.fromEntries(Object.entries(cache).filter(([path]) => path in objects));
  await writeFile(hashCachePath(notebook.id), `${JSON.stringify({ keyId: config.keyId, files: kept } satisfies HashCache)}\n`).catch(() => undefined);

  const db = await gzip(await readFile(join(snapshot.path, SNAPSHOT_DATABASE)));
  const dbPut = await target.put(databaseName(folder, snapshot.id), seal(key, databaseName(folder, snapshot.id), db));
  if (!dbPut.ok) return dbPut;

  const manifest: RemoteManifest = {
    version: 1,
    computer: { id: config.computerId, name: hostname() },
    notebook,
    snapshot: snapshot.manifest,
    objects
  };
  const name = manifestName(folder, snapshot.id);
  const manifestPut = await target.put(name, seal(key, name, Buffer.from(JSON.stringify(manifest))));
  return manifestPut.ok ? ok(sent) : manifestPut;
};

const readManifest = async (target: BackupTarget, key: Buffer, folder: string, id: string): Promise<Result<RemoteManifest>> => {
  const name = manifestName(folder, id);
  const got = await target.get(name);
  if (!got.ok) return got;
  if (!got.value) return err(new Error(`Snapshot ${id} is missing from ${target.label}.`));
  const plain = open(key, name, got.value);
  if (!plain.ok) return plain;
  const manifest = parseRemoteManifest(plain.value.toString('utf8'));
  return manifest ? ok(manifest) : err(new Error(`Snapshot ${id}'s manifest in ${target.label} can't be read.`));
};

export interface CloudRunResult {
  readonly uploaded: readonly string[];
  readonly pruned: number;
  /** Set when nothing was sent because uploads are paused (hosted backups without a license). */
  readonly paused: string | null;
}

/**
 * Uploads each notebook's newest snapshot that isn't there yet, then prunes what remote
 * retention doesn't keep, and file objects nothing refers to any more. Run under the backup
 * lock. Records how it went in the settings, for the Backups page.
 */
export const uploadToCloud = async (now: Date = new Date()): Promise<Result<CloudRunResult>> => {
  const setup = await configured();
  if (!setup.ok) return setup;
  const { config, key, target } = setup.value;
  const paused = await pausedReason(config.destination);
  if (paused) {
    await recordCloudRun({ at: now.toISOString(), ok: false, message: paused });
    return ok({ uploaded: [], pruned: 0, paused });
  }

  const run = async (): Promise<Result<CloudRunResult>> => {
    const keys = await readKeyFile(target);
    if (!keys.ok) return keys;
    if (keys.value?.keyId !== config.keyId) {
      return err(new Error(`${target.label} doesn't hold this computer's backup keys any more (it was emptied, or set up again from another computer). Set cloud backups up again.`));
    }
    const listed = await target.list(SNAPSHOTS_PREFIX);
    if (!listed.ok) return listed;
    const remote = remoteSnapshots(listed.value);
    let stored: Set<string> | null = null;
    const uploaded: string[] = [];
    let pruned = 0;

    for (const notebook of await readNotebooks()) {
      const folder = notebookFolder(key, config.computerId, notebook.id);
      let ids = [...(remote.get(folder) ?? [])];
      const latest = (await listSnapshots(notebook.id))[0] ?? null;
      if (latest && needsUpload(latest.id, ids)) {
        if (!stored) {
          const objects = await target.list(OBJECTS_PREFIX);
          if (!objects.ok) return objects;
          stored = new Set(objects.value.map((o) => o.name.slice(OBJECTS_PREFIX.length)));
        }
        const sent = await uploadSnapshot(target, key, config, notebook, latest, folder, stored);
        if (!sent.ok) return err(new Error(`${notebook.name}: ${sent.error.message}`));
        uploaded.push(`${notebook.id}/${latest.id}`);
        ids = [latest.id, ...ids];
      }
      const prune = snapshotsToPrune(ids, now);
      if (prune.length) {
        // The manifest first, so a snapshot cut off halfway reads as incomplete, never as whole.
        const removed = await target.remove([...prune.map((id) => manifestName(folder, id)), ...prune.map((id) => databaseName(folder, id))]);
        if (!removed.ok) return removed;
        pruned += prune.length;
      }
    }

    const leftovers = incompleteSnapshotObjects(listed.value, now);
    if (leftovers.length) {
      const removed = await target.remove(leftovers);
      if (!removed.ok) return removed;
    }

    // Collect file objects nothing refers to, after pruning (about once a day per notebook).
    if (pruned > 0 || leftovers.length > 0) {
      const after = await target.list(SNAPSHOTS_PREFIX);
      if (!after.ok) return after;
      const referenced = new Set<string>();
      for (const [folder, ids] of remoteSnapshots(after.value)) {
        for (const id of ids) {
          const manifest = await readManifest(target, key, folder, id);
          // A manifest that can't be read (another key's) keeps every object: nothing is removed.
          if (!manifest.ok) return ok({ uploaded, pruned, paused: null });
          for (const hash of Object.values(manifest.value.objects)) referenced.add(hash);
        }
      }
      const objects = await target.list(OBJECTS_PREFIX);
      if (!objects.ok) return objects;
      const removed = await target.remove(orphanObjects(objects.value, referenced, now));
      if (!removed.ok) return removed;
    }
    return ok({ uploaded, pruned, paused: null });
  };

  let result: Result<CloudRunResult>;
  try {
    result = await run();
  } catch (error) {
    result = err(new Error(message(error)));
  }
  await recordCloudRun(result.ok
    ? { at: now.toISOString(), ok: true, message: result.value.uploaded.length ? `Uploaded ${result.value.uploaded.length} snapshot(s)` : 'Nothing new to upload' }
    : { at: now.toISOString(), ok: false, message: result.error.message });
  return result;
};

/**
 * "Back up now": snapshots every notebook that changed since its last snapshot, then uploads.
 * Run under the backup lock.
 */
export const snapshotAndUpload = async (now: Date = new Date()): Promise<Result<CloudRunResult>> => {
  for (const notebook of await readNotebooks()) {
    try {
      await createSnapshot({ notebook: notebook.id, reason: 'cloud backup', now });
    } catch (error) {
      return err(new Error(`Couldn't snapshot ${notebook.name}: ${message(error)}`));
    }
  }
  return uploadToCloud(now);
};

/** The notebooks backed up there, from every computer that uses this destination, each with its snapshots. */
export const listCloud = async (): Promise<Result<readonly CloudNotebookSummary[]>> => {
  const setup = await configured();
  if (!setup.ok) return setup;
  const { config, key, target } = setup.value;
  const listed = await target.list(SNAPSHOTS_PREFIX);
  if (!listed.ok) return listed;
  const local = new Set((await readNotebooks()).map((n) => n.id));
  const out: CloudNotebookSummary[] = [];
  for (const [folder, ids] of remoteSnapshots(listed.value)) {
    const newest = ids[0];
    if (!newest) continue;
    const manifest = await readManifest(target, key, folder, newest);
    if (!manifest.ok) continue;
    const m = manifest.value;
    out.push({
      folder,
      id: m.notebook.id,
      name: m.notebook.name,
      profile: m.notebook.profile,
      computer: m.computer.name,
      thisComputer: m.computer.id === config.computerId,
      local: local.has(m.notebook.id),
      counts: m.snapshot.counts,
      files: m.snapshot.files.length,
      snapshots: ids.map((id) => ({ id, createdAt: parseSnapshotId(id)?.toISOString() ?? id }))
    });
  }
  return ok(out.sort((a, b) => Number(b.thisComputer) - Number(a.thisComputer) || a.name.localeCompare(b.name)));
};

const integrityOk = async (path: string): Promise<boolean> => {
  const client = createClient({ url: `file:${path}` });
  try {
    return String((await client.execute('PRAGMA integrity_check')).rows[0]?.[0] ?? '') === 'ok';
  } catch {
    return false;
  } finally {
    client.close();
  }
};

/** Writes a downloaded snapshot (database and files) into `root`, checking every piece. */
const writeSnapshotInto = async (
  target: BackupTarget,
  key: Buffer,
  folder: string,
  manifest: RemoteManifest,
  root: string
): Promise<Result<void>> => {
  const id = manifest.snapshot.id;
  const dbName = databaseName(folder, id);
  const sealed = await target.get(dbName);
  if (!sealed.ok) return sealed;
  if (!sealed.value) return err(new Error(`Snapshot ${id}'s database is missing from ${target.label}.`));
  const plain = open(key, dbName, sealed.value);
  if (!plain.ok) return plain;
  const db = await gunzip(plain.value);
  if (createHash('sha256').update(db).digest('hex') !== manifest.snapshot.dbSha256) {
    return err(new Error(`Snapshot ${id}'s database doesn't match its manifest.`));
  }
  await mkdir(join(root, 'files'), { recursive: true });
  await writeFile(join(root, SNAPSHOT_DATABASE), db);
  if (!(await integrityOk(join(root, SNAPSHOT_DATABASE)))) return err(new Error(`Snapshot ${id}'s database failed its integrity check.`));

  for (const f of manifest.snapshot.files) {
    const hash = manifest.objects[f.path];
    if (!hash || !isSafeFilePath(f.path)) return err(new Error(`Snapshot ${id} lists a file it has no copy of: ${f.path}`));
    const got = await target.get(objectName(hash));
    if (!got.ok) return got;
    if (!got.value) return err(new Error(`${f.path} is missing from ${target.label}.`));
    const bytes = open(key, objectName(hash), got.value);
    if (!bytes.ok) return bytes;
    if (blindName(key, 'file', bytes.value) !== hash) return err(new Error(`${f.path} doesn't match its manifest.`));
    const dest = join(root, 'files', ...f.path.split('/'));
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes.value);
  }
  return ok(undefined);
};

/**
 * Brings a snapshot back from the destination. When this computer has no notebook with its id,
 * it becomes that notebook, ready to open. When it has one, the snapshot is added to that
 * notebook's local snapshots, and `remry backup restore` puts it in place while the app is closed,
 * after snapshotting what it replaces.
 */
export const downloadFromCloud = async (folder: string, snapshot: string = 'latest'): Promise<Result<CloudDownload>> => {
  if (!/^[0-9a-f]{32}$/.test(folder)) return err(new Error('Give a notebook\'s `folder` from backupCloud.list.'));
  const setup = await configured();
  if (!setup.ok) return setup;
  const { key, target } = setup.value;
  const listed = await target.list(notebookPrefix(folder));
  if (!listed.ok) return listed;
  const ids = remoteSnapshots(listed.value).get(folder) ?? [];
  const id = snapshot === 'latest' ? ids[0] : ids.find((i) => i === snapshot);
  if (!id) return err(new Error(snapshot === 'latest' ? 'That notebook has no snapshots there.' : `Snapshot ${snapshot} isn't there. backupCloud.list lists them.`));

  const manifest = await readManifest(target, key, folder, id);
  if (!manifest.ok) return manifest;
  const m = manifest.value;
  const notebooks = await readNotebooks();

  if (notebooks.some((n) => n.id === m.notebook.id)) {
    const final = join(backupsDir(settings, m.notebook.id), id);
    const command = `remry backup restore ${id} --notebook ${m.notebook.id}`;
    if (existsSync(join(final, 'manifest.json'))) return ok({ notebook: m.notebook.id, snapshot: id, into: 'snapshot', command });
    const partial = join(backupsDir(settings, m.notebook.id), `.${id}.partial`);
    await rm(partial, { recursive: true, force: true });
    const written = await writeSnapshotInto(target, key, folder, m, partial).catch((error: unknown) => err(new Error(message(error))));
    if (!written.ok) {
      await rm(partial, { recursive: true, force: true });
      return written;
    }
    const local: SnapshotManifest = { ...m.snapshot, reason: `downloaded from ${m.computer.name}: ${m.snapshot.reason}` };
    await writeFile(join(partial, 'manifest.json'), `${JSON.stringify(local, null, 2)}\n`);
    await rename(partial, final);
    return ok({ notebook: m.notebook.id, snapshot: id, into: 'snapshot', command });
  }

  // A notebook this computer doesn't have: the snapshot becomes it. Its notebook.json is written
  // last, so the notebook only appears once its database and files are in place.
  const dir = notebookDir(settings, m.notebook.id);
  if (existsSync(dir)) return err(new Error(`There's already a folder for notebook ${m.notebook.id} without a notebook.json. Move it out of Notebooks first.`));
  const partial = `${dir}.partial`;
  await rm(partial, { recursive: true, force: true });
  const written = await writeSnapshotInto(target, key, folder, m, partial).catch((error: unknown) => err(new Error(message(error))));
  if (!written.ok) {
    await rm(partial, { recursive: true, force: true });
    return written;
  }
  await rename(partial, dir);
  // writeSnapshotInto names the database as a snapshot does, which is also the notebook's file name.
  if (!existsSync(databasePath(settings, m.notebook.id)) || !existsSync(filesDir(settings, m.notebook.id))) {
    return err(new Error(`Notebook ${m.notebook.id} wasn't written completely.`));
  }
  const profile = NOTEBOOK_PROFILES.includes(m.notebook.profile) ? m.notebook.profile : 'work';
  await getNotebookStore().create({ id: m.notebook.id, name: m.notebook.name, profile, createdAt: m.notebook.createdAt });
  return ok({ notebook: m.notebook.id, snapshot: id, into: 'notebook', command: null });
};
