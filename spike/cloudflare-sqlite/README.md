# Spike: Remry on Cloudflare Durable Object SQLite

Throwaway code that answers one question from `docs/HOSTED.md`: can Remry's Prisma 7 + SQLite code run on a Cloudflare Durable Object's SQLite? **Yes.** Remry's real tRPC router (`src/shared/trpc/router.ts`) ran unchanged inside a Durable Object, through a ~250-line Prisma driver adapter.

Everything ran locally in Cloudflare's runtime (`wrangler dev`, workerd), with no Cloudflare account. Real-network numbers (cold starts, latency from a phone) still need a deploy.

## Results (2026-12-31, wrangler 4.177, Prisma 7.8.0)

| Check | Result |
|---|---|
| Bundle (router + Prisma `small` compiler + adapter) | **1.06 MB gzipped** (3.6 MB raw); paid limit 10 MB |
| All 28 migrations in a fresh DO | ✓ 60 ms. 32 tables, 43 triggers, FTS5 `search_index`. Only change: the 2 `PRAGMA foreign_keys=OFF/ON` lines dropped (their `defer_foreign_keys` does the job) |
| Interactive `$transaction(async tx => …)` | ✓ commits; ✓ a throw rolls the writes back |
| Batch `$transaction([...])` with a failing write | ✓ all of it rolled back |
| A write arriving during an open 50-write transaction that then fails | ✓ waits for it, survives its rollback |
| `updateMany` count | ✓ rows changed (`changes()`), not rows written by triggers |
| 26 checks through the real router (`scripts/flows.ts`) | ✓ people, duplicate-name guard, lead relation, groups, members, projects, notes, todos, sheet pages, relations, branding (interactive transaction), `search.query`, `search.recall`, archive, delete |
| Same calls on local libsql vs the DO (`scripts/compare.ts`) | ✓ identical shapes and values (dates, numbers, booleans) |
| 89-person notebook, in the local runtime | writes 6.8 ms each; `person.list` p50 9.9 ms, `search.query` 8.7 ms, `todo.list` 9.1 ms (over HTTP); 540 KiB |
| Importing a local notebook row by row (`scripts/import.ts`) | ✓ 536 rows, 24 tables in 19 ms, every count equal; triggers rebuilt all 273 search rows; "cafe" finds "Café" |

### Findings that change the design

- **The adapter works as planned.** `startTransaction` opens `ctx.storage.transaction(async …)` and holds it until Prisma commits or rolls back; a lock keeps other requests out, as `@prisma/adapter-libsql` does. Column types are inferred from values, as in `@prisma/adapter-d1`.
- **An open transaction blocks the object's other events, timers included.** A transaction that awaited a `setTimeout` stalled until Prisma's 5 s timeout rolled it back. So a transaction must never wait on a timer, `fetch` or anything outside the database. Remry's two (`src/api/branding/operations.ts`) don't. A lint rule or review note should keep it that way.
- **A new notebook needs `notebook.create`'s seeding** (`setUpModules` in `src/api/notebook/routes.ts`: group and relation kinds). The DO here seeds on first start; hosted, the Account DO's `notebook.create` would.
- **The router bundles as is** once `registry.server.ts`'s Prisma import resolves (it isn't called). For real, the hosted build should not import `registry.server.ts`, `bootstrap.server.ts` or the `assist`/`remote` code at all: give `context.server.ts` a hosted variant.
- **Prisma's table rebuilds delete data here** (`/nb/<name>/fkprobe`, `foreignKeyProbe`). A DO keeps `foreign_keys` on and `PRAGMA foreign_keys=OFF` does nothing, inside a transaction or not. So a rebuild (new table, copy, `DROP TABLE` the old one, rename) deletes every row that references the dropped table with `ON DELETE CASCADE`: 0 of 2 child rows left in every variant. The spike missed it at first because fresh notebooks migrate empty. What keeps the rows: changing the table in place with `ALTER TABLE … ADD/RENAME/DROP COLUMN` (2 of 2, cascades still work), or copying the child rows into an ordinary table first and back after (2 of 2; `TEMP` tables are refused with `SQLITE_AUTH`, and it has to cover grandchildren). Renaming the old table aside under `legacy_alter_table` doesn't: with foreign keys on, the children's references follow the rename.
- **Error objects don't cross DO RPC:** a `Result`'s `error` came back `{}`. The DO must send `{ message }`.

## Running it

```bash
cd spike/cloudflare-sqlite
bun install
bun scripts/bundle-migrations.ts        # prisma/migrations → src/migrations.gen.ts
./node_modules/.bin/prisma generate --schema schema.prisma
# the router imports src/shared/registry.server.ts, which imports ../../generated/prisma/client:
mkdir -p ../../generated && ln -sfn ../spike/cloudflare-sqlite/generated/prisma ../../generated/prisma
./node_modules/.bin/wrangler dev --port 8799

bun scripts/flows.ts                    # core flows through the router
curl localhost:8799/nb/t1/report        # migrations
curl localhost:8799/nb/t1/transactions  # transaction checks
bun scripts/bench.ts                    # 89-person timings
```

`scripts/compare.ts local|remote|diff` and `scripts/import.ts <working-notes.db>` need a local notebook in `data/test` (`scripts/fill-local.ts`), made with the normal Prisma client, so remove the symlink and run `bunx prisma generate` at the repo root for those steps.

## Files

- `src/adapter.ts`: the Prisma driver adapter (`PrismaDurableSqliteFactory`)
- `src/migrate.ts`: migrations in `transactionSync`, recorded in `_prisma_migrations`
- `src/notebook-do.ts`: the Notebook DO: Registry, the router's `call`, test endpoints, row import
- `src/worker.ts`: `/nb/<name>/<action>` routing (no login; the hosted design adds it)
- `schema.prisma`: the repo's schema with `runtime = "workerd"` and `compilerBuild = "small"`
