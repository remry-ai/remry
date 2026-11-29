import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  defaultImageSourceDeps,
  expandHome,
  fetchImage,
  loadImageSource,
  pickImageSource,
  readImageFile,
  refuseAppSources,
  type ImageSourceDeps
} from '../_image-source';
import { EDITOR_IMAGE_SPEC, imageMarkdown, insertImageMarkdown } from '../_images';

// The first bytes of each kind, enough for sniffFileType.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const SMALL = { ...EDITOR_IMAGE_SPEC, maxBytes: 64 };

const message = (result: { ok: boolean; error?: Error }): string => (result.ok ? '(it worked)' : result.error!.message);

describe('pickImageSource', () => {
  it('takes exactly one source, naming all three otherwise', () => {
    expect(pickImageSource({ path: '/a.png' })).toEqual({ ok: true, value: 'path' });
    for (const source of [{}, { path: '/a.png', url: 'https://x/a.png' }, { dataBase64: 'aa', path: '/a', url: 'https://x' }]) {
      const text = message(pickImageSource(source));
      expect(text).toMatch(/exactly one of path .* url .* dataBase64/);
    }
  });
});

describe('expandHome', () => {
  it('expands ~ and ~/ only', () => {
    expect(expandHome('~', '/home/me')).toBe('/home/me');
    expect(expandHome('~/Pictures/a.png', '/home/me')).toBe('/home/me/Pictures/a.png');
    expect(expandHome('~other/a.png', '/home/me')).toBe('~other/a.png');
    expect(expandHome('/abs/a.png', '/home/me')).toBe('/abs/a.png');
  });
});

describe('readImageFile', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'remry-image-source-'));
    await writeFile(join(dir, 'a.png'), PNG);
    await writeFile(join(dir, 'a.jpg'), JPEG);
    await writeFile(join(dir, 'a.gif'), GIF);
    await writeFile(join(dir, 'a.webp'), WEBP);
    await writeFile(join(dir, 'notes.jpg'), 'SECRET_KEY=abc\n');
    await writeFile(join(dir, 'big.png'), Buffer.concat([PNG, Buffer.alloc(100)]));
    await writeFile(join(dir, 'empty.png'), '');
    await mkdir(join(dir, 'folder'));
    await symlink(join(dir, 'folder'), join(dir, 'link-to-folder'));
    await symlink(join(dir, 'a.png'), join(dir, 'link-to-png'));
  });
  afterAll(async () => rm(dir, { recursive: true, force: true }));

  it.each([
    ['a.png', 'image/png', PNG],
    ['a.jpg', 'image/jpeg', JPEG],
    ['a.gif', 'image/gif', GIF],
    ['a.webp', 'image/webp', WEBP],
    ['link-to-png', 'image/png', PNG]
  ])('reads %s as %s', async (name, type, bytes) => {
    const result = await readImageFile(join(dir, name), SMALL);
    expect(result.ok && result.value.contentType).toBe(type);
    expect(result.ok && Buffer.compare(result.value.bytes, bytes)).toBe(0);
  });

  it('expands ~ to the home folder', async () => {
    const result = await readImageFile('~/a.png', SMALL, { homeDir: () => dir });
    expect(result.ok).toBe(true);
  });

  it.each([
    ['a missing file', 'nope.png', /^Not found/],
    ['a folder', 'folder', /^Not a file: .* is a folder/],
    ['a symlink to a folder', 'link-to-folder', /^Not a file: .* is a folder/],
    ['an oversized file', 'big.png', /too big \(0\.0 MB\): the limit is/],
    ['a text file named .jpg', 'notes.jpg', /isn't a PNG, JPEG, GIF or WebP image: its contents say so/],
    ['an empty file', 'empty.png', /is empty/]
  ])('refuses %s', async (_, name, pattern) => {
    expect(message(await readImageFile(join(dir, name), SMALL))).toMatch(pattern);
  });

  it('refuses a relative path', async () => {
    expect(message(await readImageFile('a.png', SMALL))).toMatch(/must be absolute/);
  });

  it('never returns a non-image file, whatever it is named', async () => {
    const result = await loadImageSource({ path: join(dir, 'notes.jpg') }, SMALL);
    expect(result.ok).toBe(false);
    expect(message(result)).not.toContain('SECRET');
  });
});

describe('fetchImage', () => {
  let server: Server;
  let base: string;
  const fast: ImageSourceDeps = { ...defaultImageSourceDeps, timeoutMs: 300 };

  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = req.url ?? '/';
      if (path === '/a.png') return void res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      if (path === '/a.webp') return void res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(WEBP);
      if (path === '/page.jpg') return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end('<!doctype html><html><body>Sign in</body></html>');
      if (path === '/big-declared') return void res.writeHead(200, { 'content-length': '1000' }).end(Buffer.concat([PNG, Buffer.alloc(984)]));
      if (path === '/big-streamed') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.write(PNG);
        res.write(Buffer.alloc(100));
        return void res.end();
      }
      if (path === '/slow') return; // never answers
      const hop = /^\/hop\/(\d+)$/.exec(path);
      if (hop) {
        const n = Number(hop[1]);
        return void res.writeHead(302, { location: n > 0 ? `/hop/${n - 1}` : '/a.png' }).end();
      }
      if (path === '/to-file') return void res.writeHead(302, { location: 'file:///etc/passwd' }).end();
      res.writeHead(404, 'Not Found').end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('fetches an image, typed by its bytes not its header', async () => {
    const png = await fetchImage(`${base}/a.png`, SMALL, fast);
    expect(png.ok && png.value.contentType).toBe('image/png');
    const webp = await fetchImage(`${base}/a.webp`, SMALL, fast);
    expect(webp.ok && webp.value.contentType).toBe('image/webp');
  });

  it('follows up to 3 redirects', async () => {
    expect((await fetchImage(`${base}/hop/2`, SMALL, fast)).ok).toBe(true);
  });

  it.each([
    ['a 404', '/missing.png', /answered 404 Not Found/],
    ['a timeout', '/slow', /didn't send the image within 300 ms/],
    ['too many redirects', '/hop/3', /Too many redirects: the URL redirected more than 3 times/],
    ['a redirect to file:', '/to-file', /must be http or https, not file \(where it redirected\)/],
    ['an oversized response (by its length)', '/big-declared', /too big \(0\.0 MB\)/],
    ['an oversized response (while streaming)', '/big-streamed', /too big: the limit is/],
    ['an HTML page served as image/jpeg', '/page.jpg', /isn't a PNG, JPEG, GIF or WebP image/]
  ])('refuses %s', async (_, path, pattern) => {
    expect(message(await fetchImage(`${base}${path}`, SMALL, fast))).toMatch(pattern);
  });

  it('refuses addresses that are not http or https', async () => {
    expect(message(await fetchImage('file:///etc/hosts', SMALL, fast))).toMatch(/must be http or https, not file/);
    expect(message(await fetchImage('not a url', SMALL, fast))).toMatch(/isn't a web address/);
  });
});

describe('refuseAppSources', () => {
  it('keeps path and url to Claude\'s tools', () => {
    expect(refuseAppSources({ path: '/a.png' }, 'app').ok).toBe(false);
    expect(refuseAppSources({ url: 'https://x/a.png' }, 'app').ok).toBe(false);
    expect(refuseAppSources({ dataBase64: 'aa' }, 'app').ok).toBe(true);
    expect(refuseAppSources({ path: '/a.png' }, 'tool').ok).toBe(true);
  });
});

describe('imageMarkdown and insertImageMarkdown', () => {
  it('writes alt text on one line, escaped', () => {
    expect(imageMarkdown('docs/d/image-1.png')).toBe('![](storage://docs/d/image-1.png)');
    expect(imageMarkdown('k.png', ' Q3 [draft]\nroadmap ')).toBe('![Q3 \\[draft\\] roadmap](storage://k.png)');
  });

  it('adds the image as its own paragraph, keeping the text as it is', () => {
    const img = '![](storage://k.png)';
    expect(insertImageMarkdown('', img, 'append')).toBe(`${img}\n`);
    expect(insertImageMarkdown('# Title\nText', img, 'append')).toBe(`# Title\nText\n\n${img}\n`);
    expect(insertImageMarkdown('# Title\nText\n', img, 'append')).toBe(`# Title\nText\n\n${img}\n`);
    expect(insertImageMarkdown('# Title\nText\n\n', img, 'append')).toBe(`# Title\nText\n\n${img}\n`);
    expect(insertImageMarkdown('# Title\nText', img, 'prepend')).toBe(`${img}\n\n# Title\nText`);
  });
});
