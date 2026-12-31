// Copies a local notebook's rows into a fresh Durable Object notebook and compares counts.
import { Database } from 'bun:sqlite';
const file = process.argv[2]!;
const nb = `import-${Date.now()}`;
const db = new Database(file, { readonly: true });
const fts = db.query("SELECT name FROM sqlite_master WHERE sql LIKE '%USING fts5%'").all() as { name: string }[];
const skip = (n: string): boolean => n.startsWith('sqlite_') || n === '_prisma_migrations' || fts.some((f) => n === f.name || n.startsWith(`${f.name}_`));
const names = (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name).filter((n) => !skip(n));
const tables = names.map((name) => {
  const columns = (db.query(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map((c) => c.name);
  const rows = (db.query(`SELECT * FROM "${name}"`).values() as unknown[][]).map((r) =>
    r.map((v) => (v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : typeof v === 'bigint' ? Number(v) : v))
  );
  return { name, columns, rows };
});
const local = Object.fromEntries([...names, 'search_index'].map((n) => [n, (db.query(`SELECT count(*) AS n FROM "${n}"`).get() as { n: number }).n]));
await fetch(`http://127.0.0.1:8799/nb/${nb}/report`); // creates and migrates it
const res = (await (await fetch(`http://127.0.0.1:8799/nb/${nb}/import`, { method: 'POST', body: JSON.stringify(tables) })).json()) as any;
const remote = res.body.counts as Record<string, number>;
const rows = Object.values(local).reduce((a, b) => a + b, 0) - local['search_index']!;
const bad = Object.keys(local).filter((k) => local[k] !== remote[k]);
console.log(`${names.length} tables, ${rows} rows copied in ${res.body.ms} ms; search_index ${local['search_index']} local vs ${remote['search_index']} DO`);
console.log(bad.length ? `✗ counts differ: ${bad.map((k) => `${k} ${local[k]}/${remote[k]}`).join(', ')}` : '✓ every table matches');
// Then search it.
const hit = (await (await fetch(`http://127.0.0.1:8799/nb/${nb}/call`, { method: 'POST', body: JSON.stringify({ path: 'search.query', input: { q: 'Cmp' } }) })).json()) as any;
console.log(hit.body.result?.ok ? `✓ search on the imported notebook: ${JSON.stringify(hit.body.result.value).slice(0, 120)}…` : `✗ search failed ${JSON.stringify(hit.body)}`);
