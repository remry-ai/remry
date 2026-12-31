// Runs the same calls on the Durable Object and in-process through the normal libsql
// adapter (cli/api.ts, APP_ENV=test), then compares the result shapes value by value.
process.env['APP_ENV'] = 'test';
process.chdir(new URL('../../..', import.meta.url).pathname);
const mode = process.argv[2] as 'local' | 'remote' | 'diff';
const OUT = (m: string): string => `/tmp/claude-0/s/722636011723/scratchpad/compare-${m}.json`;

const BASE = 'http://127.0.0.1:8799';
const nb = `cmp-${Date.now()}`;
const remote = async (path: string, input: unknown): Promise<any> => {
  const r = (await (await fetch(`${BASE}/nb/${nb}/call`, { method: 'POST', body: JSON.stringify({ path, input }) })).json()) as any;
  return r.body.result;
};
const local = async (path: string, input: unknown): Promise<any> => {
  const { callProcedure } = await import('../../../cli/api');
  const o = await callProcedure(path, input, { notebook: 'cmp' });
  return o.kind === 'result' ? JSON.parse(JSON.stringify(o.result)) : o;
};

// Shape: every leaf's type, with ids, dates and generated values normalised.
const shape = (v: unknown): unknown => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? [shape(v[0]), `len ${v.length}`] : [];
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v as object).sort().map(([k, x]) => [k, shape(x)]));
  if (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) return 'iso-date';
  return typeof v;
};
const diff = (a: unknown, b: unknown, path = ''): string[] => {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return [`${path}: local ${JSON.stringify(a)} vs DO ${JSON.stringify(b)}`];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((k) => diff((a as any)[k], (b as any)[k], `${path}.${k}`));
};

const run = async (call: typeof local) => {
  const name = `Cmp ${nb}`;
  const p = (await call('person.create', { name, email: 'c@example.com', extensions: { org: { title: 'Engineer' } } })).value;
  const g = (await call('group.create', { kind: 'TEAM', name: `Team ${nb}` })).value;
  await call('group.addMember', { groupId: g.id, personId: p.id });
  await call('todo.create', { title: `Todo ${nb}`, entityType: 'PERSON', entityId: p.id, priority: 2, targetDate: '2027-01-15' });
  await call('note.add', { entityType: 'PERSON', entityId: p.id, content: `Note ${nb}` });
  const page = (await call('page.create', { title: `Sheet ${nb}`, bodyType: 'sheet', content: JSON.stringify({ columns: [{ title: 'A' }], data: [['1.5']] }) })).value;
  return {
    'person.get': await call('person.get', { id: p.id }),
    'group.get': await call('group.get', { id: g.id }),
    'todo.list': await call('todo.list', { entityType: 'PERSON', entityId: p.id }),
    'page.get': await call('page.get', { id: page.id }),
    'search.recall': await call('search.recall', { entityType: 'PERSON', entityId: p.id })
  };
};

if (mode === 'local' || mode === 'remote') {
  if (mode === 'local') {
    const { callProcedure } = await import('../../../cli/api');
    await callProcedure('notebook.create', { name: 'cmp', id: 'cmp', profile: 'work' }, {});
  }
  const result = await run(mode === 'local' ? local : remote);
  await Bun.write(OUT(mode), JSON.stringify(result, null, 1));
  if (mode === 'local') await (await import('../../../cli/api')).disconnect();
  console.log(`wrote ${OUT(mode)}`);
  process.exit(0);
}
const l = JSON.parse(await Bun.file(OUT('local')).text());
const r = JSON.parse(await Bun.file(OUT('remote')).text());
let problems = 0;
for (const key of Object.keys(l)) {
  const d = diff(shape(l[key]), shape(r[key]));
  console.log(d.length ? `✗ ${key}\n  ${d.slice(0, 12).join('\n  ')}` : `✓ ${key} same shape`);
  problems += d.length;
}
process.exit(problems ? 1 : 0);
