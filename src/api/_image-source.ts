// Cross-domain helper (not a domain): where an uploaded image comes from. Every *.uploadImage
// procedure takes exactly one of dataBase64 (the bytes as text in the call), path (a file on
// the computer Remry runs on) or url (an http or https address Remry fetches), so a client that
// can already reach a file hands Remry the file, not its bytes. Whatever the source, the bytes
// decide the type (`sniffFileType`), never a name, an extension or a Content-Type header: a path
// can only ever pull in an image, never a key or a config file.

import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { ok, err, type Result } from '$shared/utils';
import { decodeUpload, sniffFileType, type DecodedUpload, type UploadType } from '$api/_uploads';

/** The sources an upload can name; exactly one is given. */
export interface ImageSource {
  readonly dataBase64?: string;
  readonly path?: string;
  readonly url?: string;
}

/** The longest path or URL the tools take. */
const MAX_LOCATION_CHARS = 4096;

/** The Zod fields for the sources, to spread into an upload's input (the base64 limit is the procedure's). */
export const imageSourceFields = (maxBase64Chars: number) => ({
  dataBase64: z.string().max(maxBase64Chars).optional(),
  path: z.string().min(1).max(MAX_LOCATION_CHARS).optional(),
  url: z.string().min(1).max(MAX_LOCATION_CHARS).optional()
});

/** What an upload accepts: its types, how errors name them, and its size cap in bytes. */
export interface ImageSpec<T extends UploadType> {
  readonly accepted: readonly T[];
  /** "a PNG, JPEG, GIF or WebP image" */
  readonly what: string;
  readonly maxBytes: number;
}

/** What reading a source needs from outside: replaced in tests. */
export interface ImageSourceDeps {
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
  readonly homeDir: () => string;
  readonly timeoutMs: number;
  readonly maxRedirects: number;
}

export const IMAGE_FETCH_TIMEOUT_MS = 20_000;
export const IMAGE_FETCH_MAX_REDIRECTS = 3;

export const defaultImageSourceDeps: ImageSourceDeps = {
  fetch: (url, init) => fetch(url, init),
  homeDir: homedir,
  timeoutMs: IMAGE_FETCH_TIMEOUT_MS,
  maxRedirects: IMAGE_FETCH_MAX_REDIRECTS
};

export const ONE_SOURCE = 'Send exactly one of path (an image file on the computer Remry runs on), url (an http or https address to fetch it from) or dataBase64 (its bytes as base64, for a small image you already hold as data).';

/** Which one source was named, or the error saying to name exactly one. Pure. */
export const pickImageSource = (source: ImageSource): Result<'dataBase64' | 'path' | 'url'> => {
  const given = (['dataBase64', 'path', 'url'] as const).filter((k) => source[k] !== undefined);
  if (given.length !== 1) {
    return err(new Error(given.length === 0 ? `No image given. ${ONE_SOURCE}` : `Both ${given.join(' and ')} were given. ${ONE_SOURCE}`));
  }
  return ok(given[0]!);
};

const megabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;
const tooBig = (where: string, bytes: number | null, max: number): Error =>
  new Error(`${where} is too big${bytes === null ? '' : ` (${megabytes(bytes)})`}: the limit is ${megabytes(max)}. Shrink it first.`);

/** Checks the bytes are one of the spec's types, by their contents. */
const sniffed = <T extends UploadType>(bytes: Buffer, spec: ImageSpec<T>, where: string): Result<DecodedUpload<T>> => {
  if (bytes.length === 0) return err(new Error(`${where} is empty.`));
  const type = sniffFileType(bytes);
  if (!type || !(spec.accepted as readonly UploadType[]).includes(type)) {
    return err(new Error(`${where} isn't ${spec.what}: its contents say so, whatever its name or type. Send an image file.`));
  }
  return ok({ bytes, contentType: type as T });
};

/** `~` and `~/…` (or `~\…`) to the home folder; anything else as it is. Pure. */
export const expandHome = (path: string, home: string): string =>
  path === '~' ? home : /^~[/\\]/.test(path) ? join(home, path.slice(2)) : path;

const errorCode = (error: unknown): string | undefined =>
  error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : undefined;

/** Reads an image file: absolute, symlinks resolved, a regular file, under the cap, an image by its bytes. */
export const readImageFile = async <T extends UploadType>(
  given: string,
  spec: ImageSpec<T>,
  deps: Pick<ImageSourceDeps, 'homeDir'> = defaultImageSourceDeps
): Promise<Result<DecodedUpload<T>>> => {
  const path = expandHome(given.trim(), deps.homeDir());
  if (!isAbsolute(path)) {
    return err(new Error(`path must be absolute (starting with / or ~/), not "${given}". Give the image file's full path on the computer Remry runs on.`));
  }
  let real: string;
  try {
    real = await realpath(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return err(new Error(`Not found: there's no file at ${path}. Check the path; it's on the computer Remry runs on, not a sandbox's.`));
    if (code === 'EACCES' || code === 'EPERM') return err(new Error(`Can't read ${path}: permission denied.`));
    return err(new Error(`Can't read ${path} (${code ?? String(error)}).`));
  }

  // Opened before it's checked, and checked through the open handle, so it can't change in between.
  // Non-blocking, so a FIFO can't hang the open; it's refused as not a file below.
  let handle;
  try {
    handle = await open(real, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    const code = errorCode(error);
    if (code === 'EISDIR') return err(new Error(`Not a file: ${path} is a folder. Give the path of an image file in it.`));
    if (code === 'EACCES' || code === 'EPERM') return err(new Error(`Can't read ${path}: permission denied.`));
    return err(new Error(`Can't read ${path} (${code ?? String(error)}).`));
  }
  try {
    const stats = await handle.stat();
    if (stats.isDirectory()) return err(new Error(`Not a file: ${path} is a folder. Give the path of an image file in it.`));
    if (!stats.isFile()) return err(new Error(`Not a file: ${path} isn't a regular file. Give the path of an image file.`));
    if (stats.size > spec.maxBytes) return err(tooBig(`The file at ${path}`, stats.size, spec.maxBytes));

    // Read at most one byte past the cap, so a file that grew since the check is still refused.
    const buffer = Buffer.alloc(Math.min(stats.size, spec.maxBytes) + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > spec.maxBytes) return err(tooBig(`The file at ${path}`, null, spec.maxBytes));
    return sniffed(buffer.subarray(0, length), spec, `The file at ${path}`);
  } finally {
    await handle.close();
  }
};

const isRedirect = (status: number): boolean => [301, 302, 303, 307, 308].includes(status);

/** Fetches an image: http or https only, a few redirects, a timeout, the cap enforced while it streams. */
export const fetchImage = async <T extends UploadType>(
  given: string,
  spec: ImageSpec<T>,
  deps: Omit<ImageSourceDeps, 'homeDir'> = defaultImageSourceDeps
): Promise<Result<DecodedUpload<T>>> => {
  const parse = (address: string, base?: URL): URL | null => {
    try {
      return new URL(address, base);
    } catch {
      return null;
    }
  };
  let url = parse(given.trim());
  if (!url) return err(new Error(`url isn't a web address: "${given}". Send an http or https URL.`));
  const signal = AbortSignal.timeout(deps.timeoutMs);
  const waited = deps.timeoutMs >= 1000 ? `${Math.round(deps.timeoutMs / 1000)} seconds` : `${deps.timeoutMs} ms`;

  try {
    let response: Response;
    for (let redirects = 0; ; redirects++) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return err(new Error(`url must be http or https, not ${url.protocol.replace(/:$/, '')}${redirects ? ' (where it redirected)' : ''}.`));
      }
      response = await deps.fetch(url, { redirect: 'manual', signal, headers: { accept: 'image/*' } });
      if (!isRedirect(response.status)) break;
      await response.body?.cancel();
      const next = response.headers.get('location');
      if (!next) return err(new Error(`${url.host} answered with a redirect (${response.status}) but no address to go to.`));
      if (redirects >= deps.maxRedirects) return err(new Error(`Too many redirects: the URL redirected more than ${deps.maxRedirects} times. Send the image's final address.`));
      const target = parse(next, url);
      if (!target) return err(new Error(`${url.host} redirected to an address that isn't one: "${next}".`));
      url = target;
    }

    const where = `The image at ${url.href}`;
    if (!response.ok) {
      await response.body?.cancel();
      return err(new Error(`${url.host} answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''} for ${url.href}. Check the address, and that it opens without signing in.`));
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > spec.maxBytes) {
      await response.body?.cancel();
      return err(tooBig(where, declared, spec.maxBytes));
    }
    if (!response.body) return err(new Error(`${where} is empty.`));

    const chunks: Uint8Array[] = [];
    let length = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > spec.maxBytes) {
        await reader.cancel();
        return err(tooBig(where, null, spec.maxBytes));
      }
      chunks.push(value);
    }
    return sniffed(Buffer.concat(chunks, length), spec, where);
  } catch (error) {
    if (signal.aborted) return err(new Error(`${url.host} didn't send the image within ${waited}. Check the address, or download it and send its path.`));
    return err(new Error(`Couldn't fetch ${url.href}: ${error instanceof Error ? error.message : String(error)}.`));
  }
};

/** The image the upload names, from whichever one source it gives, checked against the spec. */
export const loadImageSource = async <T extends UploadType>(
  source: ImageSource,
  spec: ImageSpec<T>,
  deps: ImageSourceDeps = defaultImageSourceDeps
): Promise<Result<DecodedUpload<T>>> => {
  const which = pickImageSource(source);
  if (!which.ok) return err(which.error);
  if (which.value === 'path') return readImageFile(source.path!, spec, deps);
  if (which.value === 'url') return fetchImage(source.url!, spec, deps);
  return decodeUpload(source.dataBase64!, spec.accepted, spec.what);
};

/**
 * path and url reach this computer's disk and the network, so they're for Claude's tools (the
 * CLI and the MCP server) only. The app, which a tailnet device may be driving, sends dataBase64.
 */
export const refuseAppSources = (source: ImageSource, surface: 'app' | 'tool'): Result<void> =>
  surface === 'app' && (source.path !== undefined || source.url !== undefined)
    ? err(new Error('path and url work only from Claude\'s tools (the remry CLI and MCP server). Send the image as dataBase64.'))
    : ok(undefined);
