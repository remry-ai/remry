// Files dropped on the Import popup, with their paths: a dropped folder is walked, so its
// files keep their place in it (`Guide/Intro.md`), as a picked folder's `webkitRelativePath` did.
// Browser-only (the File System entry API); `import-files.ts` holds the pure parts.

import type { PickedFile } from './import-files';

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

/** Every entry in a folder: `readEntries` hands them over in batches until one comes back empty. */
const entriesOf = async (dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return all;
    all.push(...batch);
  }
};

const walk = async (entry: FileSystemEntry, into: PickedFile[]): Promise<void> => {
  if (entry.isFile) {
    into.push({ path: entry.fullPath.replace(/^\//, ''), file: await fileOf(entry as FileSystemFileEntry) });
    return;
  }
  if (entry.isDirectory) {
    for (const child of await entriesOf(entry as FileSystemDirectoryEntry)) await walk(child, into);
  }
};

/** The files a drop carries, folders walked; their bare names where the browser has no entries. */
export const droppedFiles = async (data: DataTransfer): Promise<readonly PickedFile[]> => {
  // Entries must be taken while the drop event runs: the list empties once it returns.
  const entries = [...data.items].flatMap((item) => {
    const entry = item.kind === 'file' ? item.webkitGetAsEntry?.() : null;
    return entry ? [entry] : [];
  });
  if (entries.length === 0) return [...data.files].map((file) => ({ path: file.name, file }));
  const files: PickedFile[] = [];
  for (const entry of entries) await walk(entry, files);
  return files;
};

/** Files from a file input. */
export const pickedFiles = (list: FileList | null): readonly PickedFile[] =>
  [...(list ?? [])].map((file) => ({ path: file.name, file }));
