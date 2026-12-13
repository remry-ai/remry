// A folder as a backup destination: an external drive, a NAS share, or a folder another
// backup app copies elsewhere. No network: the files are written like any others.

import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { ok, err, type Result } from '$shared/utils/result';
import { isSafeObjectName, type BackupTarget, type RemoteObject } from './target';

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const folderTarget = (root: string): BackupTarget => {
  const pathOf = (name: string): string | null => (isSafeObjectName(name) ? join(root, ...name.split('/')) : null);
  const unsafe = (name: string): Result<never> => err(new Error(`Refused an object name outside the backup folder: ${name}`));

  const reachable = async (): Promise<Result<void>> => {
    const s = await stat(root).catch(() => null);
    return s?.isDirectory()
      ? ok(undefined)
      : err(new Error(`The backup folder ${root} isn't there. Connect the drive, or choose another folder.`));
  };

  return {
    label: `the folder ${root}`,
    put: async (name, bytes) => {
      const path = pathOf(name);
      if (!path) return unsafe(name);
      const there = await reachable();
      if (!there.ok) return there;
      try {
        await mkdir(dirname(path), { recursive: true });
        const temporary = `${path}.${process.pid}.tmp`;
        await writeFile(temporary, bytes);
        await rename(temporary, path);
        return ok(undefined);
      } catch (error) {
        return err(new Error(`Couldn't write ${name} to ${root}: ${message(error)}`));
      }
    },
    get: async (name) => {
      const path = pathOf(name);
      if (!path) return unsafe(name);
      const there = await reachable();
      if (!there.ok) return there;
      try {
        return ok(await readFile(path));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ok(null);
        return err(new Error(`Couldn't read ${name} from ${root}: ${message(error)}`));
      }
    },
    list: async (prefix) => {
      const there = await reachable();
      if (!there.ok) return there;
      const out: RemoteObject[] = [];
      const walk = async (dir: string): Promise<void> => {
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) await walk(full);
          else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
            const name = relative(root, full).split(sep).join('/');
            if (!name.startsWith(prefix)) continue;
            const s = await stat(full);
            out.push({ name, size: s.size, modifiedAt: s.mtime });
          }
        }
      };
      // Walk only the prefix's folder, not the whole destination.
      const base = prefix.includes('/') ? prefix.slice(0, prefix.lastIndexOf('/')) : '';
      await walk(base ? join(root, ...base.split('/')) : root);
      return ok(out.sort((a, b) => a.name.localeCompare(b.name)));
    },
    remove: async (names) => {
      for (const name of names) {
        const path = pathOf(name);
        if (!path) return unsafe(name);
        await rm(path, { force: true });
      }
      return ok(undefined);
    }
  };
};
