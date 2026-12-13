// Remry Pro's hosted backups: one bucket run by Remry's seller (Tigris), reached through
// short-lived signed URLs from jweatherby.dev, which checks the license key and keeps each
// license to its own folder. Remry sends the service only the license key and object names;
// the objects themselves go straight to the bucket, already encrypted.
// The service's side of this protocol is in scripts/backup/CLAUDE.md § Hosted backups.

import { REMRY_BACKUP_SERVICE } from '$shared/types/site';
import { ok, err, type Result } from '$shared/utils/result';
import { asBody, isSafeObjectName, type BackupTarget, type RemoteObject } from './target';

/** Names signed in one request. */
const SIGN_BATCH = 100;
const REQUEST_TIMEOUT_MS = 60 * 1000;
const TRANSFER_TIMEOUT_MS = 5 * 60 * 1000;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const hostedTarget = (licenseKey: string, fetcher: typeof fetch = fetch, service: string = REMRY_BACKUP_SERVICE): BackupTarget => {
  const call = async (body: Readonly<Record<string, unknown>>): Promise<Result<Readonly<Record<string, unknown>>>> => {
    let response: Response;
    try {
      response = await fetcher(service, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ license: licenseKey, ...body }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      return err(new Error(`Couldn't reach Remry's backup service: ${message(error)}`));
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const said = isRecord(data) && typeof data['error'] === 'string' ? data['error'] : `it answered ${response.status}`;
      return err(new Error(`Remry's backup service refused: ${said}`));
    }
    return isRecord(data) ? ok(data) : err(new Error('Remry\'s backup service sent an answer this version can\'t read.'));
  };

  const sign = async (method: 'PUT' | 'GET' | 'DELETE', names: readonly string[]): Promise<Result<readonly string[]>> => {
    const urls: string[] = [];
    for (let i = 0; i < names.length; i += SIGN_BATCH) {
      const batch = names.slice(i, i + SIGN_BATCH);
      const answer = await call({ action: 'sign', method, names: batch });
      if (!answer.ok) return answer;
      const signed = answer.value['urls'];
      if (!Array.isArray(signed) || signed.length !== batch.length || !signed.every((u) => typeof u === 'string' && u.startsWith('https://'))) {
        return err(new Error('Remry\'s backup service sent signed URLs this version can\'t read.'));
      }
      urls.push(...(signed as string[]));
    }
    return ok(urls);
  };

  const transfer = async (url: string, init: RequestInit): Promise<Result<Response>> => {
    try {
      return ok(await fetcher(url, { ...init, signal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS) }));
    } catch (error) {
      return err(new Error(`Couldn't reach Remry's backup storage: ${message(error)}`));
    }
  };

  const unsafe = (names: readonly string[]): Result<never> | null => {
    const bad = names.find((n) => !isSafeObjectName(n));
    return bad ? err(new Error(`Refused object name ${bad}`)) : null;
  };

  return {
    label: 'Remry\'s hosted backups',
    put: async (name, bytes) => {
      const refused = unsafe([name]);
      if (refused) return refused;
      const signed = await sign('PUT', [name]);
      if (!signed.ok) return signed;
      const sent = await transfer(signed.value[0] ?? '', { method: 'PUT', body: asBody(bytes) });
      if (!sent.ok) return sent;
      return sent.value.ok ? ok(undefined) : err(new Error(`Remry's backup storage refused ${name} (${sent.value.status}).`));
    },
    get: async (name) => {
      const refused = unsafe([name]);
      if (refused) return refused;
      const signed = await sign('GET', [name]);
      if (!signed.ok) return signed;
      const sent = await transfer(signed.value[0] ?? '', { method: 'GET' });
      if (!sent.ok) return sent;
      if (sent.value.status === 404) return ok(null);
      return sent.value.ok
        ? ok(Buffer.from(await sent.value.arrayBuffer()))
        : err(new Error(`Remry's backup storage refused ${name} (${sent.value.status}).`));
    },
    list: async (prefix) => {
      const out: RemoteObject[] = [];
      let cursor: string | null = null;
      do {
        const answer = await call({ action: 'list', prefix, ...(cursor ? { cursor } : {}) });
        if (!answer.ok) return answer;
        const objects = answer.value['objects'];
        if (!Array.isArray(objects)) return err(new Error('Remry\'s backup service sent a list this version can\'t read.'));
        for (const o of objects) {
          if (!isRecord(o) || typeof o['name'] !== 'string') continue;
          const modified = typeof o['modifiedAt'] === 'string' ? new Date(o['modifiedAt']) : null;
          out.push({ name: o['name'], size: Number(o['size'] ?? 0), modifiedAt: modified && !Number.isNaN(modified.getTime()) ? modified : null });
        }
        const next = answer.value['cursor'];
        cursor = typeof next === 'string' && next ? next : null;
      } while (cursor);
      return ok(out);
    },
    remove: async (names) => {
      if (names.length === 0) return ok(undefined);
      const refused = unsafe(names);
      if (refused) return refused;
      const signed = await sign('DELETE', names);
      if (!signed.ok) return signed;
      for (const [i, url] of signed.value.entries()) {
        const sent = await transfer(url, { method: 'DELETE' });
        if (!sent.ok) return sent;
        if (!sent.value.ok && sent.value.status !== 404) return err(new Error(`Remry's backup storage refused to remove ${names[i]} (${sent.value.status}).`));
      }
      return ok(undefined);
    }
  };
};
