// One notebook = one Durable Object with its own SQLite. It runs Remry's real tRPC
// router (src/shared/trpc/router.ts) against a Registry whose Prisma client goes
// through the Durable Object adapter.

import { DurableObject } from 'cloudflare:workers';
import { PrismaClient } from '../generated/prisma/client';
import { appRouter } from '$shared/trpc/router';
import { createCallerFactory } from '$shared/trpc/init';
import { notebookModel } from '$shared/modules/model';
import type { Context } from '$shared/trpc/context.server';
import type { Registry } from '$shared/registry';
import type { StorageClient } from '$shared/storage/client.server';
import type { NotebookInfo } from '$shared/types/notebook';
import { PrismaDurableSqliteFactory } from './adapter';
import { migrate, type MigrateReport } from './migrate';
import { seedGroupKinds } from '$api/group-kind/operations';
import { seedPersonRelationKinds } from '$api/person-relation-kind/operations';

// Files would go to R2; the spike keeps them in memory.
const memoryStorage = (): StorageClient => {
  const files = new Map<string, { body: Uint8Array; contentType: string; modified: Date }>();
  return {
    putObject: async (key, body, contentType) => void files.set(key, { body, contentType, modified: new Date() }),
    readObject: async (key) => {
      const f = files.get(key);
      return f ? ({ body: f.body, contentType: f.contentType } as never) : null;
    },
    deleteObject: async (key) => void files.delete(key),
    deleteFolder: async (prefix) => {
      for (const key of files.keys()) if (key.startsWith(`${prefix}/`)) files.delete(key);
    },
    listFolder: async () => [],
    moveObject: async (from, to) => {
      const f = files.get(from);
      if (f) {
        files.delete(from);
        files.set(to, { ...f, modified: new Date() });
      }
    },
    pathFor: () => null
  };
};

const logger: Registry['logger'] = {
  info: (o, m) => console.log(m ?? '', o),
  warn: (o, m) => console.warn(m ?? '', o),
  error: (o, m) => console.error(m ?? '', o),
  debug: () => {}
};

export class NotebookDO extends DurableObject {
  readonly #prisma: PrismaClient;
  readonly #registry: Registry;
  #migration: MigrateReport | null = null;
  #migrationError: string | null = null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.#prisma = new PrismaClient({ adapter: new PrismaDurableSqliteFactory(ctx.storage) });
    this.#registry = {
      prisma: this.#prisma,
      now: () => new Date(),
      uuid: () => crypto.randomUUID(),
      logger,
      storage: memoryStorage()
    };
    void ctx.blockConcurrencyWhile(async () => {
      try {
        this.#migration = migrate(ctx.storage);
        // A new notebook: seed its kinds, as notebook.create does (setUpModules).
        if (this.#migration.applied.includes('20260912230832_init')) {
          const model = notebookModel('work');
          await seedGroupKinds(this.#registry, model.groupKinds);
          await seedPersonRelationKinds(this.#registry, model.personRelationKinds);
        }
      } catch (error) {
        this.#migrationError = error instanceof Error ? error.message : String(error);
      }
    });
  }

  #context(): Context {
    const notebook: NotebookInfo = { id: 'spike', name: 'Spike', profile: 'work', createdAt: new Date(0).toISOString() };
    return {
      reg: this.#registry,
      notebook,
      model: notebookModel(notebook.profile),
      notebooks: {
        list: async () => [notebook],
        create: async () => {},
        rename: async () => {},
        setProfile: async () => {},
        getDefault: async () => notebook.id,
        setDefault: async () => {}
      },
      surface: 'tool',
      license: async () => ({ state: 'active', licensee: { name: 'Spike', email: 'spike@example.com' }, expires: '2099-12-31', daysLeft: 999, problem: null })
    };
  }

  /** Calls a procedure by name, as cli/api.ts does. */
  async call(path: string, input: unknown): Promise<unknown> {
    const caller = createCallerFactory(appRouter)(this.#context());
    const fn = path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], caller) as (v: unknown) => Promise<unknown>;
    const started = Date.now();
    try {
      const result = (await fn(input)) as { ok?: boolean; error?: unknown };
      // Error objects don't survive the trip back from the Durable Object: send the message.
      const plain = result && result.ok === false && result.error instanceof Error ? { ...result, error: { message: result.error.message, stack: result.error.stack?.split('\n').slice(0, 6).join('\n') } } : result;
      return { ms: Date.now() - started, result: plain };
    } catch (error) {
      return { ms: Date.now() - started, thrown: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
    }
  }

  /** What the migrations left behind. */
  async report(): Promise<unknown> {
    const sql = this.ctx.storage.sql;
    const objects = sql.exec<{ type: string; n: number }>("SELECT type, count(*) AS n FROM sqlite_master GROUP BY type").toArray();
    const fts = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE sql LIKE '%USING fts5%'").toArray();
    return {
      migration: this.#migration,
      migrationError: this.#migrationError,
      objects,
      ftsTables: fts.map((r) => r.name),
      dbBytes: this.ctx.storage.sql.databaseSize
    };
  }

  /** Transaction behaviour, straight through Prisma. */
  async transactions(): Promise<unknown> {
    const p = this.#prisma;
    const out: Record<string, unknown> = {};
    let mark = Date.now();
    const lap = (label: string): void => {
      out[`ms_${label}`] = Date.now() - mark;
      mark = Date.now();
    };
    const name = `tx-${crypto.randomUUID().slice(0, 8)}`;

    // 1. Interactive transaction that commits.
    await p.$transaction(async (tx) => {
      await tx.branding.create({ data: { name: `${name}-commit` } });
    });
    out['commitKept'] = (await p.branding.count({ where: { name: `${name}-commit` } })) === 1;

    lap('commit');
    // 2. Interactive transaction that throws after a write: the write must be gone.
    try {
      await p.$transaction(async (tx) => {
        await tx.branding.create({ data: { name: `${name}-rollback` } });
        throw new Error('forced');
      });
    } catch (error) {
      out['rollbackError'] = error instanceof Error ? error.message : String(error);
    }
    out['rollbackDiscarded'] = (await p.branding.count({ where: { name: `${name}-rollback` } })) === 0;

    lap('rollback');
    // 3. Batch transaction where the second write fails: the first must be gone too.
    try {
      await p.$transaction([
        p.branding.create({ data: { name: `${name}-batch` } }),
        p.branding.create({ data: { id: 'not-unique', name: 'a' } }),
        p.branding.create({ data: { id: 'not-unique', name: 'b' } })
      ]);
    } catch (error) {
      out['batchError'] = error instanceof Error ? error.message.split('\n').at(-1) : String(error);
    }
    out['batchDiscarded'] = (await p.branding.count({ where: { name: `${name}-batch` } })) === 0;
    await p.branding.deleteMany({ where: { id: 'not-unique' } });

    lap('batch');
    // 4. A write started while a 50-write transaction runs: it must wait, not land inside it.
    const txRun = p
      .$transaction(async (tx) => {
        for (let i = 0; i < 50; i++) await tx.branding.create({ data: { name: `${name}-held` } });
        throw new Error('roll back the held ones');
      })
      .catch(() => {});
    const outside = p.branding.create({ data: { name: `${name}-outside` } }).then(() => {});
    await Promise.all([txRun, outside]);
    out['concurrentWriteSurvivesRollback'] = (await p.branding.count({ where: { name: `${name}-outside` } })) === 1;
    out['heldWritesDiscarded'] = (await p.branding.count({ where: { name: `${name}-held` } })) === 0;
    lap('concurrent');
    // 5. updateMany counts rows changed, not rows written by triggers and indexes.
    out['updateManyCount'] = (await p.branding.updateMany({ where: { name: { startsWith: name } }, data: { accentColor: '#123456' } })).count;
    return out;
  }

  /**
   * Replaces this notebook's rows with an exported notebook's (same migration level).
   * The search index isn't copied: the tables' own triggers rebuild it as rows go in.
   */
  async importRows(tables: readonly { name: string; columns: string[]; rows: unknown[][] }[]): Promise<unknown> {
    const sql = this.ctx.storage.sql;
    const started = Date.now();
    const decode = (v: unknown): SqlStorageValue =>
      v && typeof v === 'object' && '$b64' in v ? Uint8Array.from(atob(String((v as { $b64: string }).$b64)), (c) => c.charCodeAt(0)).buffer : (v as SqlStorageValue);
    this.ctx.storage.transactionSync(() => {
      sql.exec('PRAGMA defer_foreign_keys = ON');
      for (const t of tables) sql.exec(`DELETE FROM "${t.name}"`);
      for (const t of tables) {
        const cols = t.columns.map((c) => `"${c}"`).join(', ');
        const marks = t.columns.map(() => '?').join(', ');
        for (const row of t.rows) sql.exec(`INSERT INTO "${t.name}" (${cols}) VALUES (${marks})`, ...row.map(decode));
      }
    });
    const counts = Object.fromEntries(
      [...tables.map((t) => t.name), 'search_index'].map((name) => [name, Number(sql.exec(`SELECT count(*) AS n FROM "${name}"`).one()['n'])])
    );
    return { ms: Date.now() - started, counts };
  }

  /**
   * Does a Prisma-style table rebuild (new table, copy, DROP the old, rename) delete
   * the rows that reference it with ON DELETE CASCADE? Locally the migration turns
   * foreign_keys off around it; here that may do nothing.
   */
  async foreignKeyProbe(): Promise<unknown> {
    const sql = this.ctx.storage.sql;
    const setup = (p: string): void => {
      sql.exec(`DROP TABLE IF EXISTS ${p}_child; DROP TABLE IF EXISTS ${p}_parent;`);
      sql.exec(`CREATE TABLE ${p}_parent (id TEXT PRIMARY KEY, name TEXT);
        CREATE TABLE ${p}_child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES ${p}_parent(id) ON DELETE CASCADE);
        INSERT INTO ${p}_parent VALUES ('a','A'),('b','B');
        INSERT INTO ${p}_child VALUES ('1','a'),('2','b');`);
    };
    const rebuild = (p: string, toggles: string): string =>
      `${toggles.includes('defer') ? 'PRAGMA defer_foreign_keys=ON;' : ''}${toggles.includes('off') ? 'PRAGMA foreign_keys=OFF;' : ''}
       CREATE TABLE new_${p}_parent (id TEXT PRIMARY KEY, name TEXT, extra TEXT);
       INSERT INTO new_${p}_parent (id, name) SELECT id, name FROM ${p}_parent;
       DROP TABLE ${p}_parent;
       ALTER TABLE new_${p}_parent RENAME TO ${p}_parent;
       ${toggles.includes('off') ? 'PRAGMA foreign_keys=ON;' : ''}${toggles.includes('defer') ? 'PRAGMA defer_foreign_keys=OFF;' : ''}`;
    const children = (p: string): number => Number(sql.exec(`SELECT count(*) AS n FROM ${p}_child`).one()['n']);
    const out: Record<string, unknown> = {
      foreignKeysPragma: sql.exec('PRAGMA foreign_keys').toArray(),
      legacyAlterTable: sql.exec('PRAGMA legacy_alter_table').toArray()
    };
    const cases: [string, string, boolean][] = [
      ['in transactionSync, defer + off (as the migrations are written)', 'defer off', true],
      ['in transactionSync, defer only (spike migrator)', 'defer', true],
      ['plain exec, defer + off', 'defer off', false],
      ['plain exec, off only', 'off', false]
    ];
    // Fix A: move the old table aside without rewriting the children's references, then
    // drop it: nothing references it by name, so nothing cascades.
    const fixA = (p: string): string => `PRAGMA defer_foreign_keys=ON; PRAGMA legacy_alter_table=ON;
       ALTER TABLE ${p}_parent RENAME TO old_${p}_parent;
       CREATE TABLE ${p}_parent (id TEXT PRIMARY KEY, name TEXT, extra TEXT);
       INSERT INTO ${p}_parent (id, name) SELECT id, name FROM old_${p}_parent;
       DROP TABLE old_${p}_parent;
       PRAGMA legacy_alter_table=OFF;`;
    // Fix B: copy the children aside, rebuild as Prisma does, put them back.
    const fixB = (p: string): string => `PRAGMA defer_foreign_keys=ON;
       CREATE TABLE keep_${p}_child AS SELECT * FROM ${p}_child;
       ${rebuild(p, 'defer')}
       PRAGMA defer_foreign_keys=ON;
       INSERT INTO ${p}_child SELECT * FROM keep_${p}_child;
       DROP TABLE keep_${p}_child;`;
    // Fix C: change the parent in place; it's never dropped.
    const fixC = (p: string): string => `ALTER TABLE ${p}_parent ADD COLUMN extra TEXT;
       ALTER TABLE ${p}_parent RENAME COLUMN name TO title;
       ALTER TABLE ${p}_parent DROP COLUMN extra;`;
    for (const [label, script] of [['fix A: legacy_alter_table rename', fixA], ['fix B: copy children aside', fixB], ['fix C: ALTER TABLE in place', fixC]] as const) {
      const p = label.startsWith('fix A') ? 'fxa' : label.startsWith('fix B') ? 'fxb' : 'fxc';
      setup(p);
      try {
        this.ctx.storage.transactionSync(() => sql.exec(script(p)));
        const childSql = String(sql.exec(`SELECT sql FROM sqlite_master WHERE name = '${p}_child'`).one()['sql']);
        const fkProblems = sql.exec(`PRAGMA foreign_key_check(${p}_child)`).toArray().length;
        const kept = children(p);
        sql.exec(`DELETE FROM ${p}_parent WHERE id = 'a'`);
        const cascades = children(p) === kept - 1;
        out[label] = `children kept: ${kept} of 2; child still references ${/REFERENCES (\S+)/.exec(childSql)?.[1]}; FK problems: ${fkProblems}; cascade still works: ${cascades}`;
      } catch (error) {
        out[label] = `error: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    cases.forEach(([label, toggles, inTx], i) => {
      const p = `fk${i}`;
      setup(p);
      try {
        if (inTx) this.ctx.storage.transactionSync(() => sql.exec(rebuild(p, toggles)));
        else sql.exec(rebuild(p, toggles));
        out[label] = `children left: ${children(p)} of 2`;
      } catch (error) {
        out[label] = `error: ${error instanceof Error ? error.message : String(error)} (children left: ${children(p)})`;
      }
    });
    return out;
  }
}
