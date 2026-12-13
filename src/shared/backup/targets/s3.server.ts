// The user's own S3-compatible bucket (Tigris, AWS S3, Cloudflare R2, Backblaze B2, MinIO)
// as a backup destination, with keys they made for it. Requests are signed by $shared/backup/s3.

import { ok, err, type Result } from '$shared/utils/result';
import { EMPTY_SHA256, listUrl, objectUrl, parseListResponse, s3ErrorText, sha256Hex, signRequest } from '../s3';
import { asBody, isSafeObjectName, type BackupTarget, type RemoteObject } from './target';

export interface S3Destination {
  readonly endpoint: string;
  readonly bucket: string;
  readonly region: string;
  /** Prepended to every object name, ending in `/` or empty. */
  readonly prefix: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** Each request may take this long before it's given up (an upload of a large file included). */
const TIMEOUT_MS = 5 * 60 * 1000;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const s3Target = (d: S3Destination, fetcher: typeof fetch = fetch, now: () => Date = () => new Date()): BackupTarget => {
  const credentials = { accessKeyId: d.accessKeyId, secretAccessKey: d.secretAccessKey };

  const send = async (method: string, url: URL, body?: Uint8Array): Promise<Result<Response>> => {
    const headers = signRequest({
      method,
      url,
      payloadHash: body ? sha256Hex(body) : EMPTY_SHA256,
      credentials,
      region: d.region,
      now: now()
    });
    try {
      const response = await fetcher(url, { method, headers, body: body ? asBody(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
      return ok(response);
    } catch (error) {
      return err(new Error(`Couldn't reach ${url.host}: ${message(error)}`));
    }
  };

  const failed = async (response: Response): Promise<Result<never>> =>
    err(new Error(s3ErrorText(response.status, await response.text().catch(() => ''))));

  const keyOf = (name: string): string => `${d.prefix}${name}`;

  return {
    label: `the bucket ${d.bucket}`,
    put: async (name, bytes) => {
      if (!isSafeObjectName(name)) return err(new Error(`Refused object name ${name}`));
      const sent = await send('PUT', objectUrl(d.endpoint, d.bucket, keyOf(name)), bytes);
      if (!sent.ok) return sent;
      return sent.value.ok ? ok(undefined) : failed(sent.value);
    },
    get: async (name) => {
      if (!isSafeObjectName(name)) return err(new Error(`Refused object name ${name}`));
      const sent = await send('GET', objectUrl(d.endpoint, d.bucket, keyOf(name)));
      if (!sent.ok) return sent;
      if (sent.value.status === 404) return ok(null);
      return sent.value.ok ? ok(Buffer.from(await sent.value.arrayBuffer())) : failed(sent.value);
    },
    list: async (prefix) => {
      const out: RemoteObject[] = [];
      let token: string | undefined;
      do {
        const sent = await send('GET', listUrl(d.endpoint, d.bucket, keyOf(prefix), token));
        if (!sent.ok) return sent;
        if (!sent.value.ok) return failed(sent.value);
        const page = parseListResponse(await sent.value.text());
        for (const o of page.objects) {
          if (o.key.startsWith(d.prefix)) out.push({ name: o.key.slice(d.prefix.length), size: o.size, modifiedAt: o.lastModified });
        }
        token = page.next ?? undefined;
      } while (token);
      return ok(out);
    },
    remove: async (names) => {
      for (const name of names) {
        if (!isSafeObjectName(name)) return err(new Error(`Refused object name ${name}`));
        const sent = await send('DELETE', objectUrl(d.endpoint, d.bucket, keyOf(name)));
        if (!sent.ok) return sent;
        if (!sent.value.ok && sent.value.status !== 404) return failed(sent.value);
      }
      return ok(undefined);
    }
  };
};
