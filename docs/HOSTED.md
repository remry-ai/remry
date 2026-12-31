# Hosted Remry — design proposal

**Status: proposal, not built.** Today Remry is local-only (see the ground rules in `CLAUDE.md`). A hosted version would change three of them: local-only and loopback-bound, no auth, and data never leaves the computer. Nothing here is current behaviour.

## Goal

Point Cowork, claude.ai and the Claude phone app at your notebooks, and open them from a phone, behind a login. Sold as a paid managed service.

## Product shape

- **Paid, managed.** A customer buys a subscription and gets `<name>.remry.app`. Lapsed → read-only (login and export still work), never deleted without notice.
- **Hosted replaces local.** A notebook moves up once (`remry move-to-hosted`) and lives only in the cloud after that. No two-way sync.
- **Claude** connects through a remote MCP connector (`https://<name>.remry.app/mcp`, OAuth). Adding it on claude.ai makes it available in Cowork, claude.ai chat and the Claude mobile app. Same tools as today's stdio server.
- **Desktop app** stays, as a window on the customer's subdomain instead of on `127.0.0.1:7369`. It keeps its menus, ⌘N, ⌘F find bar, Print…, Download PDF, `remry://` links and signed updates; it loses offline use. `is_app_url`, `is_app_download` and `deep_link_path` in `desktop/src-tauri/src/main.rs` match the saved origin instead of loopback. Passkeys in the WebKit window need an Associated Domains entitlement; an emailed sign-in link works meanwhile.
- **Phone:** the web UI, made responsive and installable (PWA).
- **Off in hosted mode:** the features that run the user's own AI CLI (Convert, Chat, `/ask`; `src/shared/assist/`), Tailscale (`src/shared/remote/`), local backups and the desktop hand-off. Claude can still do PDF conversion through the connector, as the CLI path does now.
- **Still true:** notebooks are separate databases, no model calls from the server, no analytics or CDNs, the CSP.

## Fly or Cloudflare

Rough monthly costs for typical single-user use. Prices are from mid-2026 memory; re-check before deciding.

| Customers | Cloudflare | Fly, scale to zero | Fly, always on |
|---|---|---|---|
| 10 | ~$5 | ~$10 | ~$35 |
| 100 | ~$10–15 | ~$90 | ~$350 |
| 1,000 | ~$50–100 | ~$900 | ~$3,500 |
| 10,000 | ~$500–1,000 | ~$9,000 | ~$35,000 |

- **Cloudflare:** $5/month base, then pay per request, CPU time, rows and storage. Cost follows use, so idle customers cost almost nothing. One deploy for everyone. Needs a port (below).
- **Fly:** one machine and volume per customer; autostop/autostart gives scale to zero with a 1–3 s cold start. Runs today's binary nearly unchanged, but it's a fleet to update and migrate, and a volume pins a machine to one host.
- **Subdomains:** Cloudflare: wildcard DNS to the Worker, free one-level wildcard certificate; customer domains through Cloudflare for SaaS (100 free, then ~$0.10 each). Fly: a router app with a wildcard certificate (~$1/month) forwarding with `fly-replay`, or ~$0.10 per hostname.

**Chosen direction: Cloudflare**, if the spike below passes. The SQLite port is the main risk.

## Cloudflare: SQLite

Each notebook becomes a SQLite-backed Durable Object (DO), so notebooks stay separate databases with no tenant column.

### Findings

| Question | Answer |
|---|---|
| Prisma adapter for DO SQLite? | **None official.** Prisma has `@prisma/adapter-d1` only. Drizzle supports DOs (`drizzle-orm/durable-sqlite`), but switching means rewriting nearly every query. |
| Use D1 instead? | **No.** Worker bindings are fixed at deploy time, so there's no D1 per notebook or per customer, and one shared D1 needs a tenant column. D1 also has no interactive transactions. |
| Prisma 7 on Workers? | Yes. The Rust-free query compiler is ~600 KB gzipped (`compilerBuild = "small"` is smaller), inside the paid 10 MB limit. |
| FTS5 and triggers? | Supported in DO SQLite (FTS5, fts5vocab, JSON, math). |
| Transactions | `sql.exec` is synchronous and **rejects `BEGIN`/`COMMIT`/`SAVEPOINT`**; use `ctx.storage.transactionSync()` or `ctx.storage.transaction()`. |
| Foreign keys in migrations | D1 wraps everything in a transaction, so `PRAGMA foreign_keys=OFF` has no effect; `defer_foreign_keys` replaces it. DO SQLite is very likely the same (unconfirmed). |

### What this codebase needs

- Interactive `$transaction(async tx => …)`: 2, both in `src/api/branding/operations.ts`.
- Batch `$transaction([...])`: 28.
- Raw SQL: 2 (`src/api/search/operations.ts`, `src/api/health/operations.ts`).
- Migrations: 28, with 43 triggers left after later migrations drop some. Only 2 use `PRAGMA foreign_keys=OFF/ON`, and both already pair it with `defer_foreign_keys`.
- Node-only code (`node:fs`, `child_process`, `Bun.*`) is all in `src/shared` infrastructure (settings, notebooks, db, storage, assist, remote, desktop), none in the `src/api/` domains.

### Approach: a small Prisma driver adapter

`PrismaDurableSqlite` (~200–300 lines), implementing Prisma's `SqlDriverAdapter`, modelled on `@prisma/adapter-d1` (which also infers column types from values):

- `queryRaw` / `executeRaw`: `ctx.storage.sql.exec(sql, ...args)`, wrapped in resolved promises.
- `startTransaction`: open `ctx.storage.transaction(async () => { await done })`; the transaction handed to Prisma resolves `done` on commit and rejects it on rollback. A DO runs one event at a time and synchronous SQL never yields to another, so this is safe while nothing inside awaits network I/O (ours don't).
- The Registry inside the notebook's DO: `new PrismaClient({ adapter: new PrismaDurableSqlite(ctx.storage) })`, with R2-backed storage in place of `src/shared/storage/client.server.ts`.
- Migrator: a DO variant of `src/shared/db/migrate.server.ts` with migrations bundled as strings (no `node:fs`), each run in `transactionSync` inside `blockConcurrencyWhile`, still writing `_prisma_migrations` so local and hosted stay compatible, with the 2 `PRAGMA foreign_keys` lines dropped.
- Import: a DO can't take a `.db` file, so `move-to-hosted` streams rows (schema from migrations, `INSERT`s per table, then `INSERT INTO <fts>(<fts>) VALUES('rebuild')`).

Fallbacks: rewrite the 2 interactive transactions as batch ones; or Drizzle; or Fly.

### Spike result: it works

Run on 2026-12-31 in Cloudflare's local runtime (`wrangler dev`), on the `spike/cloudflare-sqlite` branch; details and how to rerun in `spike/cloudflare-sqlite/README.md`. Remry's real tRPC router ran unchanged inside a Durable Object through a ~250-line adapter.

- **Bundle:** 1.06 MB gzipped (limit 10 MB).
- **Migrations:** all 28 in 60 ms, with triggers and FTS5; only the 2 `PRAGMA foreign_keys` lines dropped.
- **Transactions:** commit, rollback on a throw, a failed batch rolled back whole, and a concurrent write kept out of an open transaction.
- **Core flows:** 26 checks through the router (people, groups, projects, notes, todos, pages, relations, branding, search, recall, archive, delete) pass, and the same calls return identical results on local libsql and the DO.
- **Speed (89 people, local runtime, over HTTP):** reads ~10 ms, writes ~7 ms.
- **Import:** 536 rows copied row by row in 19 ms, every table's count equal, the search index rebuilt by its triggers.

What it changed in the design:

- A transaction must never wait on a timer or `fetch`: while one is open, the object takes no other events, so it stalls until Prisma's 5 s timeout. Remry's two don't.
- The hosted build needs its own tRPC context, so it doesn't import `registry.server.ts`, `bootstrap.server.ts` or the `assist`/`remote` code.
- A `Result`'s `Error` doesn't survive Durable Object RPC; send its message.
- New notebooks need `notebook.create`'s seeding (group and relation kinds), done by the Account DO.

Still unmeasured: cold starts and latency on Cloudflare's network, which need an account and a deploy.

## Cloudflare: routing

```
<name>.remry.app/app/...  ─┐
<name>.remry.app/mcp      ─┤→ Worker → Account DO  acct:<customerId>
                           │         → Notebook DO nb:<customerId>/<notebookId>
                           │         → R2          <customerId>/<notebookId>/...
```

1. **Subdomain → customer:** `*.remry.app` points at one Worker. KV maps the slug to a fixed customer id, so a slug can be renamed.
2. **Auth:** a session cookie scoped to that subdomain (UI) or an OAuth bearer token (`/mcp`, via `workers-oauth-provider`). It names a customer id, which must match step 1, else 403. DO names are built only from the authenticated id, never from the URL.
3. **Account DO:** the notebook list with names and profiles (replacing `settings.json` and `notebook.json`), the default notebook, sessions, OAuth clients and tokens, plan status.
4. **Notebook DO:** runs the tRPC call (`stub.call(path, input)` over DO RPC) against its own SQLite with the existing router.
5. **Files:** R2 under the notebook's prefix, served only through the Worker after the login check.

- **UI:** SvelteKit on `adapter-cloudflare` in the Worker; `/api/trpc` and page loads forward to the Notebook DO. The notebook is still chosen by `?notebook=`, then the cookie, then the default (`resolveNotebook`).
- **MCP:** `/mcp` wraps the pure `handleMessage` from `cli/mcp-protocol.ts`. The tool's `notebook` argument is resolved against the Account DO, then forwarded. `withAppLinks` (`cli/app-links.ts`) builds links on the customer's origin, without `open=app`.
- **`notebook.*`** goes to the Account DO; a new Notebook DO migrates itself on first use.
- **Placement:** a DO lives near where it was first used; EU customers can be pinned with a jurisdiction.
- **Isolation:** two customers' notebooks are different objects. There's no shared table or customer column for a bug to cross.

## Phases

1. Spike (above).
2. Hosted mode flag; auth (passkey and emailed link) and the Account DO; the Notebook DO with the adapter, migrator and R2 storage.
3. Remote MCP with OAuth; add as a claude.ai connector.
4. Responsive UI and PWA.
5. Billing (Stripe, alongside the existing license functions on jweatherby.dev), read-only on lapse, data export, `move-to-hosted`.
6. Desktop app on the hosted origin; plugin points at the connector; retire the local sidecar.

## Sources

- [Cloudflare: Durable Object SQL storage](https://developers.cloudflare.com/durable-objects/api/sql-storage/)
- [Cloudflare: SQLite in Durable Objects GA](https://developers.cloudflare.com/changelog/2025-04-07-sqlite-in-durable-objects-ga/)
- [Cloudflare blog: SQLite in Durable Objects](https://blog.cloudflare.com/sqlite-in-durable-objects)
- [Cloudflare: D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/)
- [Prisma: transactions](https://docs.prisma.io/docs/orm/prisma-client/queries/transactions)
- [Prisma: Rust-free engine performance and size](https://www.prisma.io/blog/rust-to-typescript-update-boosting-prisma-orm-performance)
- [Prisma 7.3.0 (`compilerBuild`)](https://www.prisma.io/blog/prisma-orm-7-3-0)
- [Prisma: Cloudflare D1 guide (v7)](https://www.prisma.io/docs/guides/v7/deployment/cloudflare-d1)
- [Drizzle: Cloudflare Durable Objects SQLite](https://orm.drizzle.team/docs/connect-cloudflare-do)
- [Prisma issue #24208: migrations vs D1](https://github.com/prisma/prisma/issues/24208)
