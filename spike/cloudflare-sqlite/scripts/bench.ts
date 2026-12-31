// Fills a notebook with 89 people (each with a note and a todo) and times reads.
const BASE = 'http://127.0.0.1:8799';
const nb = `bench-${Date.now()}`;
const call = async (path: string, input: unknown): Promise<{ wall: number; inDo: number; value: any }> => {
  const t = performance.now();
  const r = (await (await fetch(`${BASE}/nb/${nb}/call`, { method: 'POST', body: JSON.stringify({ path, input }) })).json()) as any;
  return { wall: performance.now() - t, inDo: r.body.ms, value: r.body.result?.value };
};
const first = await call('health.check', {}).catch(() => null);
const t0 = performance.now();
for (let i = 0; i < 89; i++) {
  const p = await call('person.create', { name: `Person ${i}`, extensions: { org: { title: i % 3 ? 'Engineer' : 'Manager' } } });
  await call('note.add', { entityType: 'PERSON', entityId: p.value.id, content: `Met about the vendor renewal, round ${i}` });
  await call('todo.create', { title: `Follow up ${i}`, entityType: 'PERSON', entityId: p.value.id });
}
const fill = performance.now() - t0;
const times = async (path: string, input: unknown, n = 20): Promise<string> => {
  const ws: number[] = [];
  for (let i = 0; i < n; i++) ws.push((await call(path, input)).wall);
  ws.sort((a, b) => a - b);
  return `p50 ${ws[Math.floor(n / 2)]!.toFixed(1)} ms, p95 ${ws[Math.floor(n * 0.95)]!.toFixed(1)} ms`;
};
console.log(`fill: 267 writes in ${fill.toFixed(0)} ms (${(fill / 267).toFixed(1)} ms each, over HTTP)`);
console.log(`person.list (89):   ${await times('person.list', {})}`);
console.log(`search.query:       ${await times('search.query', { q: 'vendor renewal' })}`);
console.log(`home.feed / todos:  ${await times('todo.list', {})}`);
const report = (await (await fetch(`${BASE}/nb/${nb}/report`)).json()) as any;
console.log(`database size: ${(report.body.dbBytes / 1024).toFixed(0)} KiB`);
