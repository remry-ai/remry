// Cloud backups end to end against ./data/test: set up with a passphrase, upload, find nothing
// readable in the destination, upload again with nothing new, list, then bring snapshots back,
// both as a notebook this computer lacks and as a local snapshot restored over the notebook,
// joining from "another computer" with the recovery key. Once to a folder and once to your own
// bucket (a small S3 stand-in on 127.0.0.1, which checks requests are signed). Hosted backups
// are refused without Remry Pro, before any request.

import { describe, it, expect, afterAll } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { getRegistry } from '../../src/shared/registry.server';
import { getReadyRegistry } from '../../src/shared/db/bootstrap.server';
import { settings } from '../../src/shared/settings/server/index.server';
import { backupsDir, filesDir, notebookDir } from '../../src/shared/settings/server/paths';
import { getNotebookStore } from '../../src/shared/notebooks/current.server';
import { listSnapshots } from '../../src/shared/backup/snapshots.server';
import { snapshotId } from '../../src/shared/backup/retention';
import { readCloudSettings, writeCloudSettings, type CloudDestination } from '../../src/shared/backup/cloud-config.server';
import { connectCloud, disconnectCloud, downloadFromCloud, listCloud, uploadToCloud } from '../../src/shared/backup/cloud.server';
import { createSnapshot } from '../../src/shared/backup/snapshot.server';
import { restoreSnapshot } from '../../scripts/backup/restore';
import { appRouter } from '../../src/shared/trpc/router';
import { createCallerFactory } from '../../src/shared/trpc/init';
import { createNotebookContext } from '../../src/shared/trpc/context.server';
import { resolveCurrentNotebook } from '../../src/shared/notebooks/current.server';
import { TEST_NOTEBOOK } from './test-notebooks';

const CLOSED_PORT = 9;
const PASSPHRASE = 'a long enough passphrase';
const at = (hour: number, minute = 0): Date => new Date(Date.UTC(2026, 11, 20, hour, minute, 0));
const value = <T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error }): T => {
  if (!result.ok) throw result.error;
  return result.value;
};

const allFiles = (root: string): string[] =>
  readdirSync(root, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? allFiles(join(root, e.name)) : [join(root, e.name)]);

// A stand-in for an S3 bucket: path-style PUT, GET, DELETE and ListObjectsV2, refusing unsigned requests.
const bucket = new Map<string, Buffer>();
const s3 = createServer((req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    if (!String(req.headers['authorization'] ?? '').startsWith('AWS4-HMAC-SHA256 Credential=test-key/')) {
      res.writeHead(403).end('<Error><Code>AccessDenied</Code><Message>Unsigned</Message></Error>');
      return;
    }
    const url = new URL(req.url ?? '/', 'http://x');
    const [, name, ...rest] = url.pathname.split('/');
    if (name !== 'remry-test') {
      res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
      return;
    }
    const key = decodeURIComponent(rest.join('/'));
    if (req.method === 'GET' && url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix') ?? '';
      const contents = [...bucket.keys()].filter((k) => k.startsWith(prefix)).sort()
        .map((k) => `<Contents><Key>${k}</Key><LastModified>2026-12-01T00:00:00.000Z</LastModified><Size>${bucket.get(k)?.length}</Size></Contents>`);
      res.writeHead(200).end(`<ListBucketResult><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`);
    } else if (req.method === 'PUT') {
      bucket.set(key, Buffer.concat(chunks));
      res.writeHead(200).end();
    } else if (req.method === 'DELETE') {
      bucket.delete(key);
      res.writeHead(204).end();
    } else {
      const bytes = bucket.get(key);
      if (bytes) res.writeHead(200).end(bytes);
      else res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
    }
  });
});

afterAll(() => {
  s3.close();
});

const destinationRoot = resolve('data/test/destination');

const roundTrip = async (destination: CloudDestination, travelId: string, day: number, stored: () => readonly Buffer[]): Promise<void> => {
  const at = (hour: number, minute = 0): Date => new Date(Date.UTC(2026, 11, day, hour, minute, 0));
  const taken = snapshotId(at(9));
  await disconnectCloud();

  // A file and a snapshot holding it.
  mkdirSync(join(filesDir(settings, TEST_NOTEBOOK), 'docs'), { recursive: true });
  writeFileSync(join(filesDir(settings, TEST_NOTEBOOK), 'docs', 'secret.txt'), 'The quarterly numbers are confidential');
  await createSnapshot({ notebook: TEST_NOTEBOOK, force: true, reason: 'cloud test', now: at(9) });

  // A notebook to lose and get back.
  const store = getNotebookStore();
  if (!existsSync(notebookDir(settings, travelId))) await store.create({ id: travelId, name: 'Travel', profile: 'home', createdAt: at(8).toISOString() });
  await (await getReadyRegistry(travelId)).prisma.person.create({ data: { id: 'person_guide', name: 'Mountain Guide' } });
  await createSnapshot({ notebook: travelId, force: true, reason: 'cloud test', now: at(9) });

  // Too short a passphrase, then set up.
  expect((await connectCloud({ destination, passphrase: 'short' }, at(10))).ok).toBe(false);
  const setup = value(await connectCloud({ destination, passphrase: PASSPHRASE }, at(10)));
  expect(setup.created).toBe(true);
  expect(setup.recoveryKey).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  expect(JSON.stringify(await readCloudSettings())).not.toContain(PASSPHRASE);

  const first = value(await uploadToCloud(at(10)));
  expect(first.uploaded).toEqual(expect.arrayContaining([`${TEST_NOTEBOOK}/${taken}`, `${travelId}/${taken}`]));
  expect((await readCloudSettings())?.lastRun).toMatchObject({ ok: true });

  // Nothing readable left the computer: no names, no file text, no notebook ids, not even compressed.
  for (const bytes of stored()) {
    for (const plain of [bytes, (() => { try { return gunzipSync(bytes); } catch { return Buffer.alloc(0); } })()]) {
      const text = plain.toString('latin1');
      expect(text).not.toContain('Alice');
      expect(text).not.toContain('Mountain Guide');
      expect(text).not.toContain('quarterly numbers');
      expect(text).not.toContain('SQLite format');
    }
  }

  expect(value(await uploadToCloud(at(10, 5))).uploaded).toEqual([]);

  const listed = value(await listCloud());
  const work = listed.find((n) => n.id === TEST_NOTEBOOK);
  const travel = listed.find((n) => n.id === travelId);
  expect(work).toMatchObject({ thisComputer: true, local: true, files: 1 });
  expect(travel?.snapshots.map((s) => s.id)).toEqual([taken]);

  // "Another computer": no settings, no travel notebook, no local snapshot of the first.
  await disconnectCloud();
  rmSync(notebookDir(settings, travelId), { recursive: true, force: true });
  rmSync(backupsDir(settings, travelId), { recursive: true, force: true });
  rmSync(join(backupsDir(settings, TEST_NOTEBOOK), taken), { recursive: true, force: true });
  await getRegistry(travelId).prisma.$disconnect();

  const wrong = await connectCloud({ destination, passphrase: 'not the passphrase' }, at(11));
  expect(wrong.ok).toBe(false);
  const joined = value(await connectCloud({ destination, recoveryKey: setup.recoveryKey ?? '' }, at(11)));
  expect(joined).toMatchObject({ created: false, recoveryKey: null });

  // Each computer has its own folders; this one hasn't uploaded yet.
  const again = value(await listCloud());
  expect(again.every((n) => !n.thisComputer)).toBe(true);

  // A notebook this computer lacks comes back as that notebook.
  const travelBack = value(await downloadFromCloud(travel?.folder ?? ''));
  expect(travelBack).toMatchObject({ notebook: travelId, into: 'notebook', command: null });
  expect((await store.list()).find((n) => n.id === travelId)).toMatchObject({ name: 'Travel', profile: 'home' });
  expect((await (await getReadyRegistry(travelId)).prisma.person.findUnique({ where: { id: 'person_guide' } }))?.name).toBe('Mountain Guide');

  // One it has comes back as a local snapshot, then restores over it.
  const workBack = value(await downloadFromCloud(work?.folder ?? '', taken));
  expect(workBack).toMatchObject({ into: 'snapshot', command: `remry backup restore ${taken} --notebook ${TEST_NOTEBOOK}` });
  expect((await listSnapshots(TEST_NOTEBOOK)).some((s) => s.id === taken)).toBe(true);
  rmSync(join(filesDir(settings, TEST_NOTEBOOK), 'docs', 'secret.txt'));
  value(await restoreSnapshot(TEST_NOTEBOOK, taken, { appPort: CLOSED_PORT, now: at(12) }));
  expect(readFileSync(join(filesDir(settings, TEST_NOTEBOOK), 'docs', 'secret.txt'), 'utf8')).toBe('The quarterly numbers are confidential');

  // The new computer uploads into folders of its own, from its next snapshots.
  await createSnapshot({ notebook: travelId, force: true, reason: 'cloud test', now: at(12, 20) });
  value(await uploadToCloud(at(12, 30)));
  expect(value(await listCloud()).filter((n) => n.thisComputer).map((n) => n.id).sort()).toEqual([TEST_NOTEBOOK, travelId].sort());

  // Clean up for the next destination.
  await disconnectCloud();
  await getRegistry(travelId).prisma.$disconnect();
  rmSync(notebookDir(settings, travelId), { recursive: true, force: true });
  rmSync(backupsDir(settings, travelId), { recursive: true, force: true });
};

describe('cloud backups', () => {
  it('round-trips through a folder', async () => {
    rmSync(destinationRoot, { recursive: true, force: true });
    mkdirSync(destinationRoot, { recursive: true });
    await roundTrip({ kind: 'folder', path: destinationRoot }, 'travel', 1, () =>
      allFiles(destinationRoot).filter((f) => !f.endsWith('keys.json')).map((f) => readFileSync(f)));
    expect(statSync(join(destinationRoot, 'keys.json')).isFile()).toBe(true);
  });

  it('round-trips through an S3 bucket, with signed requests', async () => {
    s3.listen(0, '127.0.0.1');
    await once(s3, 'listening');
    const port = (s3.address() as AddressInfo).port;
    const destination: CloudDestination = {
      kind: 's3', endpoint: `http://127.0.0.1:${port}`, bucket: 'remry-test', region: 'auto', prefix: 'remry/',
      accessKeyId: 'test-key', secretAccessKey: 'test-secret'
    };
    await roundTrip(destination, 'trip', 2, () => [...bucket].filter(([k]) => !k.endsWith('keys.json')).map(([, v]) => v));
    expect([...bucket.keys()].every((k) => k.startsWith('remry/'))).toBe(true);

    const wrongBucket = await connectCloud({ destination: { ...destination, bucket: 'nope' }, passphrase: PASSPHRASE }, at(13));
    expect(wrongBucket.ok).toBe(false);
    if (!wrongBucket.ok) expect(wrongBucket.error.message).toContain('Check the bucket name');
  });

  it('refuses hosted backups without Remry Pro, and keeps setup out of the tools', async () => {
    await writeCloudSettings(null);
    const notebook = await resolveCurrentNotebook({ explicit: TEST_NOTEBOOK });
    if (!notebook.ok) throw notebook.error;
    const api = createCallerFactory(appRouter)(await createNotebookContext(notebook.value));
    const outcome = await api.backupCloud.setUp({ destination: { kind: 'hosted' }, passphrase: PASSPHRASE });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.message).toContain('Hosted backups is part of Remry Pro');
    expect(await readCloudSettings()).toBeNull();
    await writeCloudSettings(null);

    const { procedures } = await import('../../cli/api');
    const names = procedures.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['backupCloud.status', 'backupCloud.backUpNow', 'backupCloud.list', 'backupCloud.download']));
    expect(names).not.toContain('backupCloud.setUp');
    expect(names).not.toContain('backupCloud.setPassphrase');
  });
});
