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
}
