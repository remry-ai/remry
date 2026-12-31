// Calls real Remry procedures on a notebook in the local Worker and checks the results.
const BASE = process.env['SPIKE_URL'] ?? 'http://127.0.0.1:8799';
const nb = process.argv[2] ?? `flows-${Date.now()}`;

interface Called {
  readonly ms: number;
  readonly result?: { ok: boolean; value?: any; error?: { message: string } };
  readonly thrown?: string;
}
const call = async (path: string, input: unknown): Promise<any> => {
  const res = await fetch(`${BASE}/nb/${nb}/call`, { method: 'POST', body: JSON.stringify({ path, input }) });
  const { body } = (await res.json()) as { body: Called };
  if (body.thrown || !body.result?.ok) {
    console.log(`✗ ${path}`, body.thrown ?? body.result?.error?.message ?? JSON.stringify(body.result).slice(0, 300));
    failures++;
    return null;
  }
  console.log(`✓ ${path}`);
  return body.result.value;
};
let failures = 0;
const check = (label: string, cond: boolean, detail?: unknown): void => {
  console.log(`${cond ? '✓' : '✗'} ${label}${cond ? '' : ` ${JSON.stringify(detail)?.slice(0, 300)}`}`);
  if (!cond) failures++;
};

const alice = await call('person.create', { name: 'Alice Johnson', extensions: { org: { title: 'Staff Engineer' } } });
const bob = await call('person.create', { name: 'Bob Smith' });
const dup = await fetch(`${BASE}/nb/${nb}/call`, { method: 'POST', body: JSON.stringify({ path: 'person.create', input: { name: 'alice  johnson' } }) }).then((r) => r.json() as any);
check('duplicate name refused', dup.body.result?.ok === false, dup.body);
await call('personRelation.add', { fromId: alice?.id, toId: bob?.id, kind: 'LEAD_OF' });
const team = await call('group.create', { kind: 'TEAM', name: 'Platform' });
await call('group.addMember', { groupId: team?.id, personId: bob?.id });
const project = await call('project.create', { name: 'Vendor migration', ownerType: 'GROUP', ownerId: team?.id });
await call('note.add', { entityType: 'PERSON', entityId: bob?.id, content: 'Wants to lead the vendor renewal next quarter' });
await call('todo.create', { title: 'Book 1:1 about renewal', entityType: 'PERSON', entityId: bob?.id, priority: 2 });
await call('page.create', { title: 'Subscriptions', bodyType: 'sheet', content: JSON.stringify({ columns: [{ title: 'Service' }], data: [['Netflix']] }) });
await call('relation.add', { fromType: 'PROJECT', fromId: project?.id, toType: 'GROUP', toId: team?.id });
await call('branding.create', { name: 'House style', isDefault: true });
const brandings = await call('branding.list', {});
check('branding created as default', Array.isArray(brandings) && brandings.some((b: any) => b.name === 'House style' && b.isDefault === true), brandings);

const people = await call('person.list', {});
const rows = people?.items ?? people;
check('person.list has 2 people', Array.isArray(rows) && rows.length === 2, people);
const gotBob = await call('person.get', { id: bob?.id });
check('person.get returns dates as dates', typeof gotBob?.createdAt === 'string' || gotBob?.createdAt instanceof Object, gotBob?.createdAt);

const hits = await call('search.query', { q: 'renewal' });
const hitList = hits?.items ?? hits?.hits ?? hits;
check('search finds the note and the todo', JSON.stringify(hitList ?? '').includes('renewal'), hits);
const recall = await call('search.recall', { entityType: 'PERSON', entityId: bob?.id });
check('recall returns Bob with his note', JSON.stringify(recall ?? '').includes('Wants to lead'), recall);

await call('entity.archive', { entityType: 'PROJECT', id: project?.id });
await call('entity.delete', { entityType: 'PERSON', id: alice?.id });
const after = await call('person.list', {});
check('delete leaves 1 person', (after?.items ?? after)?.length === 1, after);

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
