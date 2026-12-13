// The little of the S3 API cloud backups need (put, get, delete, list), signed with AWS
// Signature Version 4, so any S3-compatible bucket works (Tigris, AWS, R2, Backblaze B2,
// MinIO) with no SDK. Pure: building and signing requests and reading list responses.
// Requests are path-style: <endpoint>/<bucket>/<key>.

import { createHash, createHmac } from 'node:crypto';

export interface S3Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export interface SignInput {
  readonly method: string;
  readonly url: URL;
  /** Headers to sign besides host, x-amz-date and x-amz-content-sha256 (lower-case names). */
  readonly headers?: Readonly<Record<string, string>>;
  /** Hex SHA-256 of the body. */
  readonly payloadHash: string;
  readonly credentials: S3Credentials;
  readonly region: string;
  readonly now: Date;
}

export const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export const sha256Hex = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

const hmac = (key: Uint8Array | string, data: string): Buffer => createHmac('sha256', key).update(data).digest();

/** AWS's URI encoding: everything but A–Z a–z 0–9 - _ . ~ percent-encoded, and `/` too unless it separates a path. */
export const awsEncode = (value: string, keepSlash = false): string =>
  [...Buffer.from(value, 'utf8')].map((byte) => {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-_.~]/.test(c) || (keepSlash && c === '/')) return c;
    return `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');

const amzDate = (now: Date): string => now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const canonicalQuery = (url: URL): string =>
  [...url.searchParams.entries()]
    .map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

/** The headers to send with the request: the ones given plus x-amz-date, x-amz-content-sha256 and authorization. */
export const signRequest = (input: SignInput): Record<string, string> => {
  const date = amzDate(input.now);
  const day = date.slice(0, 8);
  const headers: Record<string, string> = {
    ...Object.fromEntries(Object.entries(input.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()])),
    host: input.url.host,
    'x-amz-content-sha256': input.payloadHash,
    'x-amz-date': date
  };
  const names = Object.keys(headers).sort();
  const canonical = [
    input.method,
    // The path as sent, already encoded by objectUrl.
    input.url.pathname || '/',
    canonicalQuery(input.url),
    names.map((n) => `${n}:${headers[n]}\n`).join(''),
    names.join(';'),
    input.payloadHash
  ].join('\n');
  const scope = `${day}/${input.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', date, scope, sha256Hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${input.credentials.secretAccessKey}`, day), input.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  const { host: _host, ...send } = headers;
  return {
    ...send,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`
  };
};

/** <endpoint>/<bucket>/<key>, each part of the key encoded. */
export const objectUrl = (endpoint: string, bucket: string, key: string): URL =>
  new URL(`${endpoint.replace(/\/+$/, '')}/${awsEncode(bucket)}/${awsEncode(key, true)}`);

/** A ListObjectsV2 request for one page under `prefix`. */
export const listUrl = (endpoint: string, bucket: string, prefix: string, continuationToken?: string): URL => {
  const url = new URL(`${endpoint.replace(/\/+$/, '')}/${awsEncode(bucket)}`);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', prefix);
  if (continuationToken) url.searchParams.set('continuation-token', continuationToken);
  return url;
};

export interface ListedObject {
  readonly key: string;
  readonly size: number;
  readonly lastModified: Date | null;
}

const unescapeXml = (text: string): string =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unescapeXml(m[1] ?? '') : null;
};

/** One page of a ListObjectsV2 response, and the token for the next page when it's cut short. */
export const parseListResponse = (xml: string): { readonly objects: readonly ListedObject[]; readonly next: string | null } => {
  const objects: ListedObject[] = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const body = m[1] ?? '';
    const key = tag(body, 'Key');
    if (key === null) continue;
    const modified = tag(body, 'LastModified');
    const date = modified ? new Date(modified) : null;
    objects.push({ key, size: Number(tag(body, 'Size') ?? 0), lastModified: date && !Number.isNaN(date.getTime()) ? date : null });
  }
  const truncated = tag(xml, 'IsTruncated') === 'true';
  return { objects, next: truncated ? tag(xml, 'NextContinuationToken') : null };
};

/** The message of an S3 error response (<Error><Code>…<Message>…), for an error the user reads. */
export const s3ErrorText = (status: number, body: string): string => {
  const code = tag(body, 'Code');
  const message = tag(body, 'Message');
  const said = [code, message].filter(Boolean).join(': ');
  const hint = status === 403 ? ' Check the access key, its secret and that the key may use this bucket.'
    : status === 404 && code === 'NoSuchBucket' ? ' Check the bucket name and the endpoint.'
    : '';
  return `The bucket answered ${status}${said ? ` (${said})` : ''}.${hint}`;
};
