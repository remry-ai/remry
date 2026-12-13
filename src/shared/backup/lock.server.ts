// The backup lock, <data dir>/Backups/.lock: one Remry process at a time takes snapshots or
// uploads them (the MCP server, the app, the LaunchAgent, a manual run). A lock older than
// STALE_LOCK_MS was left by a process that died mid-backup and is taken over.

import { mkdir, open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { settings } from '$shared/settings/server/index.server';
import { backupsRoot } from '$shared/settings/server/paths';

/** A lock older than this was left by a process that died mid-backup. */
export const STALE_LOCK_MS = 15 * 60 * 1000;

/** Pure. Whether a lock file with this age can be taken over. */
export const isLockStale = (lockMtimeMs: number, nowMs: number, staleMs = STALE_LOCK_MS): boolean =>
  nowMs - lockMtimeMs > staleMs;

const lockPath = (): string => join(backupsRoot(settings), '.lock');

/**
 * Runs `work` while holding the backup lock. Resolves to null, without running it,
 * when another process holds a fresh lock.
 */
export const withBackupLock = async <T>(work: () => Promise<T>, now: () => Date = () => new Date()): Promise<T | null> => {
  await mkdir(backupsRoot(settings), { recursive: true });
  const path = lockPath();
  const take = async (): Promise<boolean> => {
    const handle = await open(path, 'wx').catch(() => null);
    if (!handle) return false;
    await handle.writeFile(`${process.pid}\n`);
    await handle.close();
    return true;
  };
  if (!(await take())) {
    const held = await stat(path).catch(() => null);
    if (held && !isLockStale(held.mtimeMs, now().getTime())) return null;
    await rm(path, { force: true });
    if (!(await take())) return null;
  }
  try {
    return await work();
  } finally {
    await rm(path, { force: true });
  }
};
