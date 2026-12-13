// Cloud backup settings for this computer: `cloudBackup` in <data dir>/settings.json (written
// 0600). It holds the destination, the bucket's keys for your own bucket, and the data key,
// so hourly uploads run with no one there to type a passphrase. The notebooks beside it are
// unencrypted anyway; the data key only matters for what leaves the computer.

import { randomBytes } from 'node:crypto';
import { settings } from '$shared/settings/server/index.server';
import { readRootSettings, updateRootSettings } from '$shared/settings/server/root-settings.server';
import type { CloudLastRun } from '$shared/types/cloud-backup';
import type { S3Destination } from './targets/s3.server';

export type CloudDestination =
  | { readonly kind: 'hosted' }
  | ({ readonly kind: 's3' } & S3Destination)
  | { readonly kind: 'folder'; readonly path: string };

export interface CloudBackupSettings {
  readonly destination: CloudDestination;
  /** Base64. */
  readonly dataKey: string;
  readonly keyId: string;
  /** This computer's id in the destination (its notebooks' folders are blinded with it). */
  readonly computerId: string;
  readonly since: string;
  readonly lastRun?: CloudLastRun;
}

const KEY = 'cloudBackup';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown): value is string => typeof value === 'string';

/** Pure. The stored settings, or null when missing or not readable as cloud backup settings. */
export const parseCloudSettings = (value: unknown): CloudBackupSettings | null => {
  if (!isRecord(value) || !str(value['dataKey']) || !str(value['keyId']) || !str(value['computerId']) || !str(value['since'])) return null;
  const d = value['destination'];
  if (!isRecord(d)) return null;
  let destination: CloudDestination;
  if (d['kind'] === 'hosted') destination = { kind: 'hosted' };
  else if (d['kind'] === 'folder' && str(d['path'])) destination = { kind: 'folder', path: d['path'] };
  else if (d['kind'] === 's3' && str(d['endpoint']) && str(d['bucket']) && str(d['region']) && str(d['prefix'])
    && str(d['accessKeyId']) && str(d['secretAccessKey'])) {
    destination = {
      kind: 's3', endpoint: d['endpoint'], bucket: d['bucket'], region: d['region'], prefix: d['prefix'],
      accessKeyId: d['accessKeyId'], secretAccessKey: d['secretAccessKey']
    };
  } else return null;
  const run = value['lastRun'];
  const lastRun = isRecord(run) && str(run['at']) && typeof run['ok'] === 'boolean' && str(run['message'])
    ? { at: run['at'], ok: run['ok'], message: run['message'] }
    : undefined;
  return {
    destination, dataKey: value['dataKey'], keyId: value['keyId'], computerId: value['computerId'], since: value['since'],
    ...(lastRun ? { lastRun } : {})
  };
};

export const readCloudSettings = async (): Promise<CloudBackupSettings | null> =>
  parseCloudSettings((await readRootSettings(settings))[KEY]);

export const writeCloudSettings = async (value: CloudBackupSettings | null): Promise<void> => {
  await updateRootSettings(settings, { [KEY]: value ?? undefined });
};

/** Records how a run went, keeping everything else. */
export const recordCloudRun = async (run: CloudLastRun): Promise<void> => {
  const current = await readCloudSettings();
  if (current) await writeCloudSettings({ ...current, lastRun: run });
};

export const newComputerId = (): string => randomBytes(8).toString('hex');
