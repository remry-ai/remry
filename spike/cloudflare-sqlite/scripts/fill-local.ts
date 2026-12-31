// Fills a local test notebook (APP_ENV=test) through the normal app code.
process.env['APP_ENV'] = 'test';
process.chdir(new URL('../../..', import.meta.url).pathname);
const { callProcedure, disconnect } = await import('../../../cli/api');
const call = async (path: string, input: unknown): Promise<any> => {
  const o = await callProcedure(path, input, { notebook: 'big' });
  if (o.kind !== 'result' || o.failed) throw new Error(`${path}: ${JSON.stringify(o)}`);
  return (o.result as any).value;
};
await callProcedure('notebook.create', { name: 'big', id: 'big', profile: 'work' }, {});
const teams = [await call('group.create', { kind: 'TEAM', name: 'Platform' }), await call('group.create', { kind: 'TEAM', name: 'Product' })];
let lead: string | null = null;
for (let i = 0; i < 89; i++) {
  const p = await call('person.create', { name: `Person ${i}`, extensions: { org: { title: i % 3 ? 'Engineer' : 'Manager', leadId: i % 10 ? lead : null } } });
  if (i % 10 === 0) lead = p.id;
  await call('group.addMember', { groupId: teams[i % 2].id, personId: p.id });
  await call('note.add', { entityType: 'PERSON', entityId: p.id, content: `Met about the vendor renewal, round ${i}. Café notes.` });
  await call('todo.create', { title: `Follow up ${i}`, entityType: 'PERSON', entityId: p.id, recurrence: i % 4 ? null : 'MONTHLY', targetDate: '2027-02-01' });
}
const proj = await call('project.create', { name: 'Vendor migration', ownerType: 'GROUP', ownerId: teams[0].id, status: 'in-progress' });
await call('doc.add', { entityType: 'PROJECT', entityId: proj.id, title: 'Plan', content: '# Plan\n\nMove off the old vendor.' });
await call('goal.create', { title: '99.9% uptime', ownerType: 'GROUP', ownerId: teams[0].id, period: '2026-H2', target: 99.9 });
await call('page.create', { title: 'Subscriptions', bodyType: 'sheet', content: JSON.stringify({ columns: [{ title: 'Service' }, { title: 'Monthly' }], data: [['Netflix', '15.49']] }) });
await disconnect();
console.log('filled');
