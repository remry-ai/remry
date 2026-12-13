# Testing Conventions

## Unit tests — `**/tests/*.test.spec.ts`

- Colocated with the code: `src/api/{domain}/tests/`, `src/shared/*/tests/`, `src/lib/common/tests/`, `cli/tests/`, `scripts/backup/tests/`
- Build dependencies with `createTestRegistry({ ...overrides })` from `src/shared/registry.test.ts`. Mock only the Prisma models and storage calls the operation touches, cast with `as unknown as Registry['prisma']`.
- Test logic worth testing: validation (chart specs, CLI argument coercion), planning (migrations, retention), branching and error paths. Don't unit-test straight Prisma passthroughs.
- Run: `bun run test`

## Component tests — `src/**/*.dom.spec.ts`

- For flows that only break in Svelte's real reactive runtime (an update order, a component torn down mid-navigation). Svelte components are mounted with `mount` from `svelte` in jsdom, with Svelte's browser runtime (`vitest.dom.config.ts`). `bun run test` runs them in parallel with the unit tests, as two projects of one run (`vitest.parallel.ts`).
- Mock SvelteKit's modules with `vi.mock`: `$app/state` with `src/lib/common/tests/fake-page.svelte.ts` (a reactive `page`; `setUrl` stands in for a navigation), `$app/stores`, `$app/navigation`, and `$shared/trpc/client` so nothing reaches a server.
- Change the URL, then `flushSync()` inside `expect(...).not.toThrow()`: an error thrown while the page updates is the failure.
- `entity-peek.dom.spec.ts` opens a detail page's peek of each type and leaves it with ×, Open, and another peek, with the right panel mounted beside it (`PeekHarness`), since the panel draws the peek's content. Before 0.16.28 closing a peek threw and stopped the navigation.
- `markdown-renderer.dom.spec.ts` changes a `MarkdownRenderer`'s content in place with a chart first, last and alone (reactive props from `renderer-props.svelte.ts`, charts faked without a canvas). Before 0.24.6 the old content stayed beside the new after a save.
- Make a new one fail against the broken code before trusting it.

## Integration tests — `tests/integration/*.test.ts`

- Run against real SQLite in `./data/test` (`APP_ENV=test`). `setup.ts` **refuses to run** unless the data dir resolves to `./data/test`, so it can never wipe the real notebook.
- Before each file, `setup.ts` deletes `./data/test` and calls `ensureDatabase(TEST_NOTEBOOK)`, so the real layout code creates the default notebook `notebook` and the real migrator builds its database. It then adds an empty second notebook, `other`, and seeds three people in the first: `person_alice`, `person_bob`, `person_carol`.
- Setup, like each test, has 30s (`hookTimeout`, `testTimeout`): migrating a fresh database took up to about 10s on a slow CI runner.
- Call operations with `getRegistry(TEST_NOTEBOOK)` (ids in `tests/integration/test-notebooks.ts`). Tests run single-fork and share the notebooks within a file.
- Coverage:
  - `health`
  - `notebooks`: isolation of data and files, the `notebook` procedures, resolving the current notebook, `notebookHandle` (`?notebook=`, cookie, fallback), the files route, and moving a pre-notebooks data directory
  - `notebook`: person → group (team) → note → todo → tag
  - `goals-wiki`: project owner, goal cascade, check-ins and progress, project links, mentions from content, relation and attachment cleanup on delete
  - `archive-leaks`: an archived entity of each type (and a doc on one) never shows through an active one's reads: lead and reports, members, a group's owner and a person's owned groups, children, a goal's projects, the Related list, counts, the org map, the home graph
  - `large-notebook`: 1,100 rows of each kind, with a hub of each type linked to all of them; every query procedure with each input it accepts, then deleting the hubs. It caught Prisma's assumed 999-value limit (see `prisma/CLAUDE.md`)
  - `outside-groups`: VENDOR and CLIENT seeded as external kinds, `groupKind` create and update `external`; a vendor's owner and contacts, `ownedGroups`, clearing the owner; a missing or archived owner refused; deleting the owner clears it
  - `link-text`: a file link's saved text (read before the file, `original` opens it, searchable, gone with the link; a text file's from the upload) and `sourceEditedAt` (set on add and `markSynced`, kept by one without it)
  - `last-sync`: a sync doc's or page's last sync: Claude's `sync.save`, `link.markSynced` and `link.add --synced` record one (keeping `updatedAt`), only for a sync source of a synced entity; `sync.needed` (and `--all`, current ones too), `doc.list`'s and `search.recall`'s `syncNeed` and `lastSync` (failed first, archived left out); the `last_sync` migration's backfill from the sources' times
  - `pro-features`: every Remry Pro gate through the router, without a license and with one: search and spreadsheets free; a fourth drawing refused every way it could be made (create, a body turned into one, an Excalidraw link), while existing drawings stay editable, archived ones count, deleting one frees a place and converting one isn't counted; starting to sync an entity (a first `sync.setPrompt`) locked while an existing one's prompt stays editable; AI assist, Sync now and opening to other devices locked, with turning it off always allowed
  - `remove-reports`: the `remove_reports` migration's SQL on reports set up the old way: each becomes a doc with its id (a sub-page, on a wiki page), with its notes and relations, searchable, and the table is gone
  - `doc-sources-to-links`: the `doc_sources_to_links` migration's SQL on a doc with an attached PDF: it becomes a file link on the doc (read back with `link.read`) and the column is emptied
  - `convert`: `entity.convert` for each pair: a project tree into pages (attachments, relations, docs with images, links elsewhere rewritten) and back, a synced project into a sync page and back (prompt, sources, text), a sync page into an ordinary doc, notes with replies, and each refusal (a sync doc on its own among them)
  - `sync`: an entity's sync doc: made by a first prompt, once, first among its docs; refusing edits, moves, image uploads and deletes in the editor while `sync.save` and Claude's tools (a `tool` surface: `doc.update` and `page.update` content, image uploads) write it, though not a new title or a move; an ordinary doc again once the prompt is cleared, its links no longer sources; sources only on an entity that can be synced; a `prompt` on `doc.update` or `page.update` (an older session's tools) refused, saying where it went; asking Claude to sync (`sync.request`): listed first in `sync.needed` with its holder, kept by a failed sync, cleared by one that ran, and taken back; pausing (`sync.setActive`): prompt and sources kept, out of `sync.needed`, `sync.save` and `sync.request` refused, kept by a prompt edit, reset by clearing the prompt; `sync.list`: only active syncs with a prompt, with their sync sources; tracked links alone, a doc's tracked link, paused and archived ones left out; `sync.save --diff` adding the "Sync diff" note (none without one)
  - `sync-migration`: the `sync_doc_per_entity` migration on a database built to the migration before it: each entity's newest sync doc kept, its sources moved to the entity (merged with a link it had), the others made ordinary, a sync page's links marked; and `adoptStrayFileLinks` moving a moved file link's file into its entity's folder, once
  - `export-tree`: `entity.exportTree`, a page tree and a project with docs and sub-projects, archived children left out
  - `import`: `entity.import` reading a Remry markdown export (made with the app's own planner and ZIP writer) into another notebook (a page tree with an image and links, a project with docs and a sub-project) and into the same one (skip, overwrite); plain markdown under a page with folders and a missing image; `previewImport` (source, top items, counts, ids already here, writing nothing); refusals before any write
  - `image-upload`: `doc.uploadImage` and `page.uploadImage` as Claude's tools call them: from a `path` (a key file named `.jpg` refused), exactly one source, `path` and `url` refused from the app, `insert` append and prepend keeping the text (refused on a sync page, a sync doc and a sheet, storing nothing)
  - `page-chat`: the Chat tab's saved conversation per entity, Clear, and cleanup when the entity is deleted
  - `page-loads`: every `/app` page's server load (found with `import.meta.glob`, so new pages are covered), in a work and a home notebook, with its tRPC calls answered by the real router; none may throw. A load asking for a procedure the notebook's modules don't include (`goal.list` on a home notebook's project page) made the page a 500 before 0.16.65
  - `migrate`: fresh, idempotent, edited-migration refusal, search index backfill of existing rows
  - `search`: every trigger present, each kind of text found, stemming, phrases/OR/exclusions, type and `within` filters, re-indexing on update and delete (including cleanup), archived rows hidden, `search.recall` with unlinked mentions and caps
  - `backup`: change detection, hard links, restore round trip, snapshots kept per notebook, refusal while the app runs
  - `cloud-backup`: cloud backups to a folder and to an S3 stand-in on 127.0.0.1 (refusing unsigned requests): setup with a passphrase, nothing readable in the destination, an upload with nothing new, listing, joining from "another computer" with the recovery key (a wrong passphrase refused), a missing notebook restored ready to open and an existing one as a local snapshot restored over it, each computer in folders of its own; hosted backups refused without Remry Pro, and setup kept out of the tools
  - `cli`: `bin/remry` from another directory with no server, including `--notebook`
  - `mcp`: `remry mcp` over stdio: tool list, calls (including `search_query` and `search_recall`, free, and a fourth drawing refused until `license_activate`), the `notebook` argument, errors as tool results, a `url` beside each app `path` (also after every kind of write: a page, person, doc and todo updated, a doc, todo and note added), a file uploaded as a link and read back (`link_upload`, `link_read`: text as text, an image as an image part), stdout kept to protocol messages
- Run: `bun run test:integration`

## Manual verification

- `bun run check` must have zero errors. It also type-checks `cli/` and `scripts/`.
- UI changes: run `bun run dev` and check the page in the browser
- API changes: exercise the procedure through `remry`
