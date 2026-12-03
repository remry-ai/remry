// The MCP server as Claude desktop runs it: `remry mcp` over stdio, no server running.

import { describe, it, expect, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { testLicenseKey } from '../license-test-key';

type Message = Record<string, unknown> & { result?: Record<string, unknown>; error?: { code: number; message: string } };

const server = spawn(resolve('bin/remry'), ['mcp'], { env: { ...process.env, APP_ENV: 'test' }, stdio: ['pipe', 'pipe', 'pipe'] });
const exited = new Promise<number | null>((done) => server.on('exit', done));

const nonProtocolLines: string[] = [];
const waiting = new Map<number, (message: Message) => void>();
createInterface({ input: server.stdout }).on('line', (line) => {
  let message: Message;
  try {
    message = JSON.parse(line) as Message;
  } catch {
    nonProtocolLines.push(line);
    return;
  }
  waiting.get(message['id'] as number)?.(message);
});

let nextId = 1;
const request = (method: string, params: Record<string, unknown> = {}): Promise<Message> =>
  new Promise((done) => {
    const id = nextId++;
    waiting.set(id, done);
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

const callTool = async (name: string, args: Record<string, unknown>) => {
  const result = (await request('tools/call', { name, arguments: args })).result as { content: Array<{ text: string }>; isError?: boolean };
  return { text: result.content[0]?.text ?? '', isError: result.isError === true };
};

afterAll(() => {
  if (server.exitCode === null) server.kill();
});

describe('remry mcp', () => {
  it('initializes and lists every procedure as a tool, plus snapshots', async () => {
    const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(init.result?.['protocolVersion']).toBe('2025-06-18');
    expect(init.result?.['serverInfo']).toMatchObject({ name: 'remry' });
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

    const tools = (await request('tools/list')).result?.['tools'] as Array<{ name: string; description: string; inputSchema: { properties?: Record<string, unknown> }; annotations: { destructiveHint: boolean; readOnlyHint: boolean } }>;
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(tools.length).toBeGreaterThan(60);
    // Every tool's schema sits in Claude's context: keep the list lean (cli/api.ts APP_ONLY).
    expect(tools.length).toBeLessThanOrEqual(120);
    expect(tools.filter((t) => t.description.includes('with the same inputs as')).map((t) => t.name)).toEqual([]);
    for (const hidden of ['person_delete', 'project_archive', 'goal_unarchive', 'note_remove', 'emoji_toggle', 'home_graph']) {
      expect(byName.has(hidden)).toBe(false);
    }
    expect(byName.get('person_list')?.annotations.readOnlyHint).toBe(true);
    expect(byName.get('search_query')?.annotations.readOnlyHint).toBe(true);
    expect(byName.get('search_recall')?.annotations.readOnlyHint).toBe(true);
    expect(byName.get('entity_delete')?.annotations.destructiveHint).toBe(true);
    expect(byName.get('entity_archive')?.annotations.destructiveHint).toBe(false);
    expect(byName.get('relation_remove')?.annotations.destructiveHint).toBe(true);
    expect(byName.get('goal_checkIn')?.annotations.destructiveHint).toBe(false);
    expect(byName.has('backup_snapshot')).toBe(true);
    expect(byName.has('trpcMeta_list')).toBe(false);
    expect(byName.get('person_list')?.inputSchema.properties?.['notebook']).toBeDefined();
    expect(byName.get('backup_snapshot')?.inputSchema.properties?.['notebook']).toBeDefined();
    expect(byName.get('notebook_list')?.inputSchema.properties?.['notebook']).toBeUndefined();
    // An input with a default keeps its fields: sync_needed takes `all`; sync_setActive pauses a sync.
    expect(byName.get('sync_needed')?.inputSchema.properties?.['all']).toBeDefined();
    expect(byName.get('sync_setActive')?.inputSchema.properties?.['active']).toBeDefined();
  });

  it('works in the default notebook unless a call passes `notebook`', async () => {
    expect((await callTool('person_create', { name: 'Noor Other', notebook: 'other' })).isError).toBe(false);
    const names = async (args: Record<string, unknown>) =>
      (JSON.parse((await callTool('person_list', args)).text) as Array<{ name: string }>).map((p) => p.name);
    expect(await names({ notebook: 'Other' })).toEqual(['Noor Other']);
    expect(await names({})).not.toContain('Noor Other');

    const unknown = await callTool('person_list', { notebook: 'nope' });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('There is no notebook "nope"');

    expect(JSON.parse((await callTool('backup_list', { notebook: 'other' })).text)).toEqual({ notebook: 'other', snapshots: [] });
  });

  it('gives a link to what every write changed, so Claude can show it', async () => {
    const link = (text: string) => (JSON.parse(text) as { url?: string }).url ?? '';
    const appUrl = (path: string) => new RegExp(`^http://localhost:\\d+${path.replace(/[?]/g, '\\?')}[?&]notebook=[^&]+&open=app$`);
    const page = JSON.parse((await callTool('page_create', { title: 'MCP links page' })).text) as { id: string };
    expect(link((await callTool('page_update', { id: page.id, content: 'Changed' })).text)).toMatch(appUrl(`/app/wiki/${page.id}`));
    expect(link((await callTool('person_update', { id: 'person_alice', email: 'alice@example.com' })).text)).toMatch(appUrl('/app/people/person_alice'));
    const doc = JSON.parse((await callTool('doc_add', { entityType: 'PERSON', entityId: 'person_alice', title: 'MCP links doc' })).text) as { id: string; url: string };
    expect(doc.url).toMatch(appUrl(`/app/people/person_alice?doc=${doc.id}`));
    expect(link((await callTool('doc_update', { id: doc.id, content: 'Changed' })).text)).toMatch(appUrl(`/app/people/person_alice?doc=${doc.id}`));
    const todo = JSON.parse((await callTool('todo_create', { title: 'MCP links todo', entityType: 'PERSON', entityId: 'person_bob' })).text) as { id: string; url: string };
    expect(todo.url).toMatch(appUrl(`/app/people/person_bob?popup=todo&todo=${todo.id}`));
    expect(link((await callTool('todo_update', { id: todo.id, priority: 2 })).text)).toMatch(appUrl(`/app/people/person_bob?popup=todo&todo=${todo.id}`));
    expect(link((await callTool('note_add', { entityType: 'PERSON', entityId: 'person_carol', content: 'A note' })).text)).toMatch(appUrl('/app/people/person_carol'));
  });

  it('writes and reads the notebook, keeping schema types', async () => {
    const created = await callTool('person_create', { name: '2024 Mika Tanaka', extensions: { org: { title: '2024' } } });
    expect(created.isError).toBe(false);
    const id = (JSON.parse(created.text) as { id: string }).id;
    // A full link beside the path, in the call's notebook, to open in the app (cli/app-links.ts).
    expect(JSON.parse(created.text)).toMatchObject({ path: `/app/people/${id}`, url: expect.stringMatching(new RegExp(`^http://localhost:\\d+/app/people/${id}\\?notebook=[^&]+&open=app$`)) });

    const person = JSON.parse((await callTool('person_get', { id })).text) as { name: string };
    expect(person).toMatchObject({ name: '2024 Mika Tanaka', extensions: { org: { title: '2024' } } });

    // Full-text search is free.
    expect((await callTool('search_query', { q: 'tanaka' })).isError).toBe(false);

    // Drawings are free up to 3 a notebook; a fourth is Remry Pro, refused with the way out, until a license is added.
    for (const n of [1, 2, 3]) expect((await callTool('page_create', { title: `MCP drawing ${n}`, bodyType: 'drawing' })).isError).toBe(false);
    const locked = await callTool('page_create', { title: 'MCP drawing 4', bodyType: 'drawing' });
    expect(locked.isError).toBe(true);
    expect(locked.text).toContain('3 are free in each notebook');
    expect(locked.text).toContain('license.activate');
    // Spreadsheets have no limit.
    for (const n of [1, 2, 3, 4]) expect((await callTool('page_create', { title: `MCP sheet ${n}`, bodyType: 'sheet' })).isError).toBe(false);
    expect((await callTool('license_activate', { key: testLicenseKey() })).isError).toBe(false);
    expect((await callTool('page_create', { title: 'MCP drawing 4', bodyType: 'drawing' })).isError).toBe(false);

    const found = JSON.parse((await callTool('search_query', { q: 'tanaka' })).text) as { results: Array<{ entityId: string }> };
    expect(found.results.map((r) => r.entityId)).toContain(id);
    const recall = JSON.parse((await callTool('search_recall', { entityType: 'PERSON', entityId: id })).text) as { name: string };
    expect(recall.name).toBe('2024 Mika Tanaka');
  });

  it('uploads a file as a link and reads it back: text as text, an image as an image part', async () => {
    const page = JSON.parse((await callTool('page_create', { title: 'Read test page' })).text) as { id: string };
    const csv = Buffer.from('name,amount\nHosting,120\n').toString('base64');
    const uploaded = JSON.parse((await callTool('link_upload', { entityType: 'PAGE', entityId: page.id, fileName: 'budget.csv', dataBase64: csv })).text) as { id: string; url: string };
    expect(uploaded.url).toMatch(/^storage:\/\/pages\/.+\/file-.+\.csv$/);
    expect(JSON.parse((await callTool('link_read', { id: uploaded.id })).text)).toEqual({ title: 'budget.csv', kind: 'text', text: 'name,amount\nHosting,120\n' });

    // A text file can go as its text, with no base64.
    const notes = JSON.parse((await callTool('link_upload', { entityType: 'PAGE', entityId: page.id, fileName: 'notes.md', text: '# Notes\n' })).text) as { id: string; url: string };
    expect(notes.url).toMatch(/\.md$/);
    expect((JSON.parse((await callTool('link_read', { id: notes.id })).text) as { text: string }).text).toBe('# Notes\n');
    expect((await callTool('link_upload', { entityType: 'PAGE', entityId: page.id, text: 'a', dataBase64: 'YQ==' })).isError).toBe(true);

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
    const image = JSON.parse((await callTool('link_upload', { entityType: 'PAGE', entityId: page.id, fileName: 'shot.png', dataBase64: png })).text) as { id: string };
    const read = (await request('tools/call', { name: 'link_read', arguments: { id: image.id } })).result as { content: Array<Record<string, unknown>> };
    expect(read.content[1]).toEqual({ type: 'image', mimeType: 'image/png', data: png });

    const outside = await callTool('link_read', { id: 'missing' });
    expect(outside.isError).toBe(true);
  });

  it('returns invalid input and failed operations as tool errors', async () => {
    const missing = await callTool('person_create', { email: 'mika@example.com' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('name');

    const chart = ['```chart', '{"type":"bar","labels":["a","b","c"],"series":[{"values":[1,2]}]}', '```'].join('\n');
    const bad = await callTool('page_create', { title: 'Q3 velocity', content: chart });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('chart block at line 1');
  });

  it('keeps stdout to protocol messages and exits when stdin closes', async () => {
    expect(nonProtocolLines).toEqual([]);
    server.stdin.end();
    expect(await exited).toBe(0);
  });
});
