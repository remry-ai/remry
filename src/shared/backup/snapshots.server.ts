// A notebook's local snapshots in <data dir>/Backups/<notebook>/<id>/: the manifest each one
// carries and how to list them. Taking one is snapshot.server.ts; cloud backups
// (cloud.server.ts) read them here.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { settings } from '$shared/settings/server/index.server';
import { backupsDir } from '$shared/settings/server/paths';
import { parseSnapshotId } from './retention';

export interface FileEntry {
  readonly path: string;
  readonly size: number;
  readonly mtimeMs: number;
}

export interface SnapshotManifest {
  /** 2 added `notebook`. Snapshots from before notebooks are version 1. */
  readonly version: 1 | 2;
  readonly id: string;
  readonly notebook?: string;
  readonly createdAt: string;
  readonly reason: string;
  /** Hash of every table's rows, the applied migrations and the file list. */
  readonly fingerprint: string;
  readonly dbSha256: string;
  readonly migrations: readonly string[];
  readonly counts: Readonly<Record<string, number>>;
  readonly files: readonly FileEntry[];
  readonly bytes: number;
}

export interface Snapshot {
  readonly id: string;
  readonly path: string;
  readonly manifest: SnapshotManifest;
}

/** The database file inside a snapshot folder (the same name as a notebook's). */
export const SNAPSHOT_DATABASE = 'working-notes.db';

/** A notebook's complete snapshots, newest first. */
export const listSnapshots = async (notebook: string): Promise<readonly Snapshot[]> => {
  const root = backupsDir(settings, notebook);
  const names = await readdir(root).catch(() => [] as string[]);
  const snapshots: Snapshot[] = [];
  for (const id of names.filter((n) => parseSnapshotId(n) !== null)) {
    try {
      const manifest = JSON.parse(await readFile(join(root, id, 'manifest.json'), 'utf8')) as SnapshotManifest;
      snapshots.push({ id, path: join(root, id), manifest });
    } catch {
      // Not a complete snapshot; ignore it.
    }
  }
  return snapshots.sort((a, b) => b.id.localeCompare(a.id));
};
