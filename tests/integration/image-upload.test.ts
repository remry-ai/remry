// Image uploads through the router as Claude's tools call them: from a path (the bytes decide the
// type, whatever the name), exactly one source, insert append or prepend saving the text with the
// image in it, insert refused on a sync page, path and url refused from the app, dataBase64 as before.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getRegistry } from '../../src/shared/registry.server';
import { createProject } from '../../src/api/project/operations';
import { addDoc, addDocWithContent, getDoc } from '../../src/api/attached/doc/operations';
import { getPage } from '../../src/api/page/operations';
import { setSyncPrompt } from '../../src/api/attached/sync/operations';
import { appRouter } from '../../src/shared/trpc/router';
import { createCallerFactory } from '../../src/shared/trpc/init';
import { createNotebookContext } from '../../src/shared/trpc/context.server';
import { resolveCurrentNotebook } from '../../src/shared/notebooks/current.server';
import { TEST_NOTEBOOK } from './test-notebooks';

const reg = getRegistry(TEST_NOTEBOOK);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const must = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!result.ok) throw result.error;
  return result.value;
};
const refusal = (result: { ok: boolean; error?: Error }): string => (result.ok ? '(it ran)' : result.error?.message ?? '');

let dir: string;
const callerOf = createCallerFactory(appRouter);
let tool: ReturnType<typeof callerOf>;
let app: typeof tool;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'remry-upload-'));
  await writeFile(join(dir, 'shot.png'), PNG);
  await writeFile(join(dir, 'id_rsa.jpg'), '-----BEGIN OPENSSH PRIVATE KEY-----\n');
  const notebook = await resolveCurrentNotebook({ explicit: TEST_NOTEBOOK });
  if (!notebook.ok) throw notebook.error;
  const context = await createNotebookContext(notebook.value);
  tool = callerOf(context);
  app = callerOf({ ...context, surface: 'app' });
});
afterAll(async () => rm(dir, { recursive: true, force: true }));

describe('uploading an image from a path', () => {
  it('stores it and returns key and markdown, as dataBase64 does', async () => {
    const project = must(await createProject(reg, { name: 'Upload from path' }));
    const doc = must(await addDoc(reg, 'PROJECT', project.id, { title: 'Shots' }));
    const fromPath = must(await tool.doc.uploadImage({ docId: doc.id, path: join(dir, 'shot.png') }));
    expect(fromPath.key).toMatch(new RegExp(`^docs/${doc.id}/image-.+\\.png$`));
    expect(fromPath.markdown).toBe(`![](storage://${fromPath.key})`);
    expect(fromPath.inserted).toBeUndefined();
    expect(Buffer.from((await reg.storage.readObject(fromPath.key))!.bytes).equals(PNG)).toBe(true);

    const fromBase64 = must(await tool.doc.uploadImage({ docId: doc.id, dataBase64: PNG.toString('base64') }));
    expect(fromBase64.markdown).toBe(`![](storage://${fromBase64.key})`);
    // Only uploaded: the text is unchanged.
    expect(must(await getDoc(reg, doc.id)).content).toBe('');
  });

  it('refuses a key file named .jpg, no source, and more than one', async () => {
    const page = must(await tool.page.create({ title: 'Refusals' }));
    expect(refusal(await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'id_rsa.jpg') }))).toMatch(/isn't a PNG, JPEG, GIF or WebP image/);
    expect(refusal(await tool.page.uploadImage({ pageId: page.id }))).toMatch(/No image given. Send exactly one of path .* url .* dataBase64/);
    expect(refusal(await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png'), dataBase64: PNG.toString('base64') })))
      .toMatch(/Both dataBase64 and path were given. Send exactly one of path/);
  });

  it('refuses path and url from the app, which sends dataBase64', async () => {
    const page = must(await tool.page.create({ title: 'From the app' }));
    expect(refusal(await app.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png') }))).toMatch(/only from Claude's tools/);
    expect(refusal(await app.page.uploadImage({ pageId: page.id, url: 'https://example.com/a.png' }))).toMatch(/only from Claude's tools/);
    expect((await app.page.uploadImage({ pageId: page.id, contentType: 'image/png', dataBase64: PNG.toString('base64') })).ok).toBe(true);
  });
});

describe('insert', () => {
  it('appends and prepends to a doc page, keeping its text', async () => {
    const page = must(await tool.page.create({ title: 'Whiteboard', content: '# Q3\n\nThe plan.' }));
    const appended = must(await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png'), insert: 'append', alt: 'Q3 roadmap' }));
    expect(appended.inserted).toBe(true);
    expect(appended.markdown).toBe(`![Q3 roadmap](storage://${appended.key})`);
    expect(must(await getPage(reg, page.id)).content).toBe(`# Q3\n\nThe plan.\n\n${appended.markdown}\n`);

    const prepended = must(await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png'), insert: 'prepend' }));
    const content = must(await getPage(reg, page.id)).content;
    expect(content).toBe(`${prepended.markdown}\n\n# Q3\n\nThe plan.\n\n${appended.markdown}\n`);
    // Both images are in the text, so the save's tidy kept them.
    expect(await reg.storage.readObject(appended.key)).not.toBeNull();
    expect(await reg.storage.readObject(prepended.key)).not.toBeNull();
  });

  it('appends to a doc', async () => {
    const project = must(await createProject(reg, { name: 'Insert into doc' }));
    const doc = must(await addDocWithContent(reg, 'PROJECT', project.id, { title: 'Notes', content: 'Before' }));
    const result = must(await tool.doc.uploadImage({ docId: doc.id, dataBase64: PNG.toString('base64'), insert: 'append' }));
    expect(must(await getDoc(reg, doc.id)).content).toBe(`Before\n\n${result.markdown}\n`);
  });

  it('is refused on a sync page and a sync doc, which sync.save writes, before anything is stored', async () => {
    const page = must(await tool.page.create({ title: 'Synced tiers', content: '# Tiers' }));
    must(await setSyncPrompt(reg, { entityType: 'PAGE', entityId: page.id }, 'Tiers.'));
    const before = await reg.storage.listFolder(`pages/${page.id}`);
    const pageRefusal = refusal(await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png'), insert: 'append' }));
    expect(pageRefusal).toContain('This is a sync page');
    expect(pageRefusal).toContain('sync.save');
    expect(await reg.storage.listFolder(`pages/${page.id}`)).toEqual(before);
    expect(must(await getPage(reg, page.id)).content).toBe('# Tiers');
    // Uploading without insert still works from Claude's tools, as before.
    expect((await tool.page.uploadImage({ pageId: page.id, path: join(dir, 'shot.png') })).ok).toBe(true);

    const project = must(await createProject(reg, { name: 'Synced project' }));
    const docId = must(await setSyncPrompt(reg, { entityType: 'PROJECT', entityId: project.id }, 'Scope.')).docId!;
    expect(refusal(await tool.doc.uploadImage({ docId, path: join(dir, 'shot.png'), insert: 'prepend' }))).toMatch(/sync doc.*sync\.save/s);
  });

  it('is refused on a spreadsheet page', async () => {
    const sheet = must(await tool.page.create({ title: 'Costs', bodyType: 'sheet', content: '{"columns":[{"title":"Item"}],"data":[["Rent"]]}' }));
    expect(refusal(await tool.page.uploadImage({ pageId: sheet.id, path: join(dir, 'shot.png'), insert: 'append' }))).toMatch(/this is a sheet, not a doc/);
  });
});
