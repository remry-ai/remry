import { describe, it, expect } from 'vitest';
import {
  databaseName, incompleteSnapshotObjects, isSafeFilePath, manifestName, needsUpload, objectName, orphanObjects,
  parseRemoteManifest, remoteSnapshots, snapshotsToPrune
} from '../cloud-plan';
import { snapshotId } from '../retention';
import { isSafeObjectName } from '../targets/target';
import type { RemoteObject } from '../targets/target';

const folder = 'a'.repeat(32);
const now = new Date('2026-12-01T12:00:00Z');
const obj = (name: string, ageHours = 0): RemoteObject => ({ name, size: 1, modifiedAt: new Date(now.getTime() - ageHours * 3_600_000) });

describe('remoteSnapshots', () => {
  it('counts a snapshot only once both its database and manifest are there, newest first', () => {
    const objects = [
      obj(databaseName(folder, '2026-11-30T10-00-00Z')), obj(manifestName(folder, '2026-11-30T10-00-00Z')),
      obj(databaseName(folder, '2026-12-01T10-00-00Z')), obj(manifestName(folder, '2026-12-01T10-00-00Z')),
      obj(databaseName(folder, '2026-12-01T11-00-00Z')),
      obj('snapshots/zzz/2026-12-01T10-00-00Z.db'),
      obj(objectName('f'.repeat(64)))
    ];
    expect(remoteSnapshots(objects).get(folder)).toEqual(['2026-12-01T10-00-00Z', '2026-11-30T10-00-00Z']);
    expect(remoteSnapshots(objects).size).toBe(1);
  });

  it('finds the leftovers of an upload cut short, once they are a day old', () => {
    const objects = [obj(databaseName(folder, '2026-11-01T10-00-00Z'), 30), obj(databaseName(folder, '2026-12-01T11-00-00Z'), 1)];
    expect(incompleteSnapshotObjects(objects, now)).toEqual([databaseName(folder, '2026-11-01T10-00-00Z')]);
  });
});

describe('needsUpload', () => {
  it('uploads the newest local snapshot once', () => {
    expect(needsUpload('2026-12-01T11-00-00Z', ['2026-12-01T10-00-00Z'])).toBe(true);
    expect(needsUpload('2026-12-01T11-00-00Z', ['2026-12-01T11-00-00Z'])).toBe(false);
    expect(needsUpload(null, [])).toBe(false);
  });
});

describe('snapshotsToPrune', () => {
  it('keeps one a day remotely, not every hour', () => {
    const hours = [0, 1, 2, 3, 26, 27].map((h) => snapshotId(new Date(now.getTime() - h * 3_600_000)));
    const pruned = snapshotsToPrune(hours, now);
    // The three newest are always kept; the rest keep the newest of each day.
    expect(pruned).toEqual([hours[3], hours[5]]);
  });
});

describe('orphanObjects', () => {
  it('removes file objects nothing refers to, only after the grace period', () => {
    const kept = 'b'.repeat(64);
    const old = 'c'.repeat(64);
    const fresh = 'd'.repeat(64);
    const objects = [obj(objectName(kept), 48), obj(objectName(old), 48), obj(objectName(fresh), 1)];
    expect(orphanObjects(objects, new Set([kept]), now)).toEqual([objectName(old)]);
  });
});

describe('names and paths', () => {
  it('accepts only names Remry makes', () => {
    expect(isSafeObjectName('keys.json')).toBe(true);
    expect(isSafeObjectName(databaseName(folder, '2026-12-01T10-00-00Z'))).toBe(true);
    expect(isSafeObjectName('snapshots/')).toBe(true);
    expect(isSafeObjectName('../etc/passwd')).toBe(false);
    expect(isSafeObjectName('/abs')).toBe(false);
    expect(isSafeObjectName('a/../b')).toBe(false);
  });

  it('keeps restored files inside the files folder', () => {
    expect(isSafeFilePath('docs/abc/report.pdf')).toBe(true);
    expect(isSafeFilePath('../x')).toBe(false);
    expect(isSafeFilePath('/x')).toBe(false);
    expect(isSafeFilePath('a//b')).toBe(false);
    expect(isSafeFilePath('a\\b')).toBe(false);
  });
});

describe('parseRemoteManifest', () => {
  const manifest = {
    version: 1,
    computer: { id: 'c1', name: 'Mac' },
    notebook: { id: 'work', name: 'Work', profile: 'work', createdAt: '' },
    snapshot: { id: '2026-12-01T10-00-00Z', files: [], dbSha256: 'x' },
    objects: { 'a.png': 'e'.repeat(64) }
  };

  it('reads a manifest and refuses one that is not', () => {
    expect(parseRemoteManifest(JSON.stringify(manifest))?.notebook.name).toBe('Work');
    expect(parseRemoteManifest('{}')).toBeNull();
    expect(parseRemoteManifest(JSON.stringify({ ...manifest, objects: { a: '../x' } }))).toBeNull();
    expect(parseRemoteManifest(JSON.stringify({ ...manifest, computer: undefined }))).toBeNull();
  });
});
