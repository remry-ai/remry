// Applies the bundled migrations to a Durable Object's SQLite, recording them in
// Prisma's _prisma_migrations table like src/shared/db/migrate.server.ts does, so a
// notebook's history reads the same locally and hosted.
//
// Each migration runs in transactionSync (sql.exec refuses BEGIN/COMMIT). Inside a
// transaction `PRAGMA foreign_keys=OFF` does nothing, so those lines are dropped; the
// migrations that use them also set `defer_foreign_keys`, which does work there.

import { MIGRATIONS } from './migrations.gen';

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

const withoutForeignKeyToggles = (sql: string): string =>
  sql
    .split('\n')
    .filter((line) => !/^\s*PRAGMA\s+foreign_keys\s*=/i.test(line))
    .join('\n');

export interface MigrateReport {
  readonly applied: readonly string[];
  readonly ms: number;
}

export const migrate = (storage: DurableObjectStorage): MigrateReport => {
  const started = Date.now();
  const sql = storage.sql;
  sql.exec(MIGRATIONS_TABLE);
  const done = new Set(
    sql
      .exec<{ migration_name: string }>('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')
      .toArray()
      .map((r) => r.migration_name)
  );
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.name)) continue;
    try {
      storage.transactionSync(() => {
        sql.exec(withoutForeignKeyToggles(m.sql));
        const now = Date.now();
        sql.exec(
          'INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES (?, ?, ?, ?, ?, 1)',
          crypto.randomUUID(),
          m.checksum,
          now,
          m.name,
          now
        );
      });
    } catch (error) {
      throw new Error(`Migration ${m.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    applied.push(m.name);
  }
  return { applied, ms: Date.now() - started };
};
