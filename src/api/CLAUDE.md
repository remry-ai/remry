# Backend Conventions — `src/api/`

## Domains

Each domain is flat until it hurts:

```
src/api/{domain}/
├── routes.ts         # tRPC router: Zod input validation, calls operations
├── operations.ts     # Business logic + Prisma queries
└── tests/            # Unit tests with a mocked registry, only for logic worth testing
```

Split into sub-domain folders with the same shape once an operations file passes ~300 lines or clearly holds unrelated noun-clusters.

Current domains, grouped into folders:

- `person` (core fields only) and `group` + `group-kind` (groups of kinds the notebook defines)
- `modules/`: what modules add to the core, today `person-extensions.ts` (org: title and lead in `org_person`; personal: birthday and known-as in `personal_person`)
- `entities/`: `ports.ts`, each type's label and archive state, which `_entity-labels` and `_archive` dispatch to
- `entity`: `entity.archive` and `entity.delete`, one archive and one delete for every type, dispatching to `setArchived` and each domain's delete. The CLI and MCP offer these instead of the per-type procedures (`APP_ONLY` in `cli/api.ts`), which the app keeps using
- `entity.exportTree` (app-only, `entity/export-tree.ts`): a page with its sub-pages, a project with its docs (sync doc first) then sub-projects, or a doc, with content, for the app's markdown export (`src/lib/doc/CLAUDE.md` § Markdown export); archived children left out, the root kept even if archived
- `import` (`entity.import`, on the entity router): markdown read back in. See § Importing markdown
- `convert`: `entity.convert` (on the entity router), turning a project, doc or note into a wiki page and a page into a project, doc or note. See § Converting
- `attached/` (named so, not `aux`, which Windows reserves as a device name; attach to any entity via `entityType` + `entityId`): `doc`, `note`, `todo`, `link`, `tag`, `comment`, `emoji`, `sync` (an entity's sync doc, prompt and sources; § Sync docs)
- flat (infra + top-level entities): `project`, `goal`, `page` (wiki pages), `relation`, `branding`, `home`, `search`, `health`, `trpc-meta`
- `notebook`: lists, creates and renames notebooks and sets the default. It works on the notebook store (`ctx.notebooks`), not on a database. See § Notebooks.

Loose backend helpers that aren't domains use an underscore prefix:

- `_entity-labels.ts`: entity reference → display name (`resolveEntityLabel`; for a list, `resolveEntityLabels`, one query per type however many rows). Also the existence check for owners, relations and mentions.
- `_owners.ts`: `resolveOwnerInput` validates a goal or project owner (`ownerType` + `ownerId`, set together or both null); `loadOwner` returns its name and path.
- `_duplicates.ts`: the duplicate-name guard on `person.create`, `group.create` and `project.create` (`allowDuplicate` skips it).
- `_entity-cleanup.ts`: `planEntityCleanup` and `removeFiles`, for deletes (see § Deletes).

## The Registry

Every operation receives its dependencies as the first parameter, declared with `Pick`:

```ts
// src/shared/registry.ts
export interface Registry {
  readonly prisma: PrismaClient;   // SQLite via @prisma/adapter-libsql
  readonly now: () => Date;
  readonly uuid: () => string;
  readonly logger: Logger;
  readonly storage: StorageClient; // local disk under the notebook's files/ folder
}
```

```ts
export const updateNote = async (
  reg: Pick<Registry, 'prisma'>,
  id: string,
  input: { readonly content: string }
): Promise<Result<{ readonly id: string }>> => {
  const existing = await reg.prisma.note.findUnique({ where: { id } });
  if (!existing) return err(new Error('Note not found'));
  await reg.prisma.note.update({ where: { id }, data: { content: input.content } });
  return ok({ id });
};
```

- `reg` is always the first parameter. Use `Pick<Registry, ...>`, never bare `Registry`.
- Never call `new Date()`, `crypto.randomUUID()` or `console.log` in an operation. Use `reg.now()`, `reg.uuid()`, `reg.logger`.
- `new PrismaClient()` appears only in `src/shared/registry.server.ts`, which keeps one Registry per notebook: `getRegistry(notebookId)`. Outside tRPC (a load function, a script), use `getReadyRegistry(notebookId)` from `$shared/db/bootstrap.server`, which migrates that notebook first. Tests build registries with `createTestRegistry()` from `src/shared/registry.test.ts`.
- Operations never know which notebook they're in. The Registry they're given already points at one.
- There is no LLM on the registry, and there must not be one. Claude does that work from outside. The model-backed things, the web app's file conversion and page chat, are `ctx.pdfConverter` and `ctx.pageChat` on the HTTP tRPC context only (see § Files).

## Result

Operations that can fail return `Result<T>`: `ok(value)` or `err(new Error(message))`. The message travels to the UI and the CLI as JSON (`err()` makes it serializable), so write messages a reader can act on. "chart block at line 12: series.0.values has 2 values but there are 3 labels" beats "Invalid input".

## tRPC

- `src/shared/trpc/init.ts` exports `router`, `procedure`, `middleware`. There is one kind of procedure: no auth, no org scoping.
- Context is `{ reg, notebook, notebooks, pdfConverter? }` (`context.server.ts`): the Registry of the notebook the call runs against, that notebook, the notebook store, and (over HTTP only) the PDF converter. Over HTTP the notebook comes from `event.locals.notebook`; the CLI and MCP server build the context with `createNotebookContext(notebook)`. Domain routes pass only `ctx.reg`.
- Validate inputs with Zod inline in `routes.ts`. Use `z.enum(ENTITY_TYPES)` / `z.enum(TODO_STATUSES)` from `$shared/types/enums`. SQLite has no enums, so these unions are the source of truth.
- Register new routers in `src/shared/trpc/router.ts`. The CLI (`remry`) and its MCP server (`remry mcp`) call every procedure in-process through `cli/api.ts` and `createCallerFactory`, and build their help and tool lists from `src/shared/trpc/meta.ts`, so new procedures need no CLI or MCP changes.

## Polymorphic assets

Docs, notes, todos, links, comments, emoji and tag attachments hang off any entity through `entityType` + `entityId`. The exception is docs on a wiki page: `addDoc` refuses a type that fails `acceptsDocs` (`$shared/utils/entity`), and `EntityDetailPage` hides the docs list for it. Prisma returns `entityType` as `string`; cast to `EntityType` when mapping to typed results. `entityPath()` (`$shared/utils/entity`) gives the app route; `resolveEntityLabel()` (`$api/_entity-labels`) gives the display name.

Goal and project owners (`ownerType` + `ownerId`) and both ends of a relation are polymorphic in the same way, with no foreign key.

## Deletes

Nothing polymorphic has a foreign key, so a delete cleans up after itself. Every delete (a person, group, project, goal or page, and a doc, note, todo, link or comment) calls `planEntityCleanup(reg, type, id)` and runs its `ops` in the same `$transaction` as the delete:

- delete the docs, notes, todos, links and comments attached to the entity **at any depth** (a comment on a note, a todo on that comment, replies to a note), found pass by pass until a pass finds nothing new
- delete the tag attachments, emoji and page chat of the entity and of all of those
- delete relations at either end of any of them
- clear goal and project owners that point at the entity

Each statement takes at most `CLEANUP_BATCH` (5,000) ids of one type, so a delete reaching tens of thousands of rows stays under SQLite's limit on values per statement. Deleting thousands of attached rows is still slow (about 1 ms a row, growing with the search index), since each row's search trigger deletes from `search_index` by column, which FTS5 does by scanning.

Then call `removeFiles(reg, cleanup)` once the transaction commits. It removes the file folder of the deleted entity and of every doc deleted with it (`entityFileFolder`: `docs/<id>/`, `pages/<id>/`, `projects/<id>/`…, through `storage.deleteFolder`), so a file link's file goes with its entity. Their images go to the trash first (`trashImages`: one flat `trash/` folder, `trash/docs.<id>.image-….png`) and are deleted a day later (`purgeTrash`, run on every delete and every text save; pure `planTrashPurge`), so text copied from a doc deleted first can still take them (`adoptForeignImages` looks there). Nothing else a deleted entity stored stays on disk. `src/api/tests/cleanup-prisma.ts` fakes the models it touches for unit tests.

Attaching is checked the other way: `ensureAttachable` (`_archive.ts`) refuses to attach a note, doc, todo, link, tag, comment, emoji or report to an id that doesn't exist (or is archived), and `addNote` refuses a reply whose parent is on another entity.

**What a delete takes** is shown before it in the app: `entity.deletePreview` (app-only, `entity/delete-preview.ts`, `previewDelete`) reads the same rows `planEntityCleanup` deletes (`collectAttached`) and returns them by title, with its sub-projects, sub-goals or sub-pages (and what's attached to them), goals' check-ins, and the projects and goals that lose their owner. `tests/integration/delete-preview.test.ts` checks the delete removes what it named.

Deleting a project, goal or page deletes its sub-projects, sub-goals or sub-pages at any depth, with what's attached to each, goals' check-ins and the goal–project links of all of them (`subtreeIds` and `planEntitiesCleanup` in `_entity-cleanup.ts`; a project's are deleted deepest first, since its parent link has no `ON DELETE`). Across the tree, goals and projects stay loose: deleting a project keeps the goals linked to it, and deleting a goal keeps its projects. `wouldCreateCycle` (`$shared/utils/hierarchy`) rejects a parent change that would make a loop for projects, goals and pages.

## Converting

`entity.convert --entityType --id --to` (`convert/operations.ts`, `convertEntity`) turns `PROJECT`, `DOC` or `NOTE` into a `PAGE`, and a `PAGE` into a `PROJECT`, `DOC` or `NOTE`; other pairs are refused with what to use instead. The new item gets the old one's text (a project's facts and brief as a details list, `projectPageContent`; a sheet or drawing stays one between a page and a doc, and becomes a markdown table or list only in a note, `bodyMarkdown`; pure parts in `convert/content.ts`), then:

- **What's attached moves** (`rehomeAttachments`, `convert/rehome.ts`, one transaction): notes, todos, links, comments, tags and emoji, and both ends of its relations except `MENTIONS`. The target is new, so nothing clashes. Its page chat is dropped. Files uploaded as links are copied into the new item's folder and their links pointed there (`moveLinks`), since the old folder goes with the old row.
- **Links to it are rewritten** (`relinkMentions`): every page, doc and note with a `MENTIONS` relation to the old item gets its links pointed at the new path (`relinkContent`), then its mentions re-synced, so backlinks follow. It writes past an archived source on purpose.
- **Trees convert with it:** a project's sub-projects, then its docs, become sub-pages (docs keep their links and images, which `createPage` adopts); a page's sub-pages become sub-projects, each page's text a doc on its project. A sync carries over between a project and a page (§ Sync docs). Goal links become links in the page's text.
- **Then the old row is deleted** with `planEntityCleanup`, which by then finds only its own leftovers (its MENTIONS from content now on the new item).
- It's several writes, not one transaction (pages and docs store files), so every refusal is checked before the first write: archived source, missing parent or holder, names already used by projects (unless `allowDuplicate`), a page with sub-pages going to a doc or note, a page with images or uploaded files going to a note (`hasFileLinks`). `tests/integration/convert.test.ts` covers each pair.

## Importing markdown

`entity.import` (`import/`) makes pages, projects and docs from a `.zip` (`archiveBase64`, read by `zip.ts`: stored or deflated, at most 2000 files and 200 MB unpacked) or loose `files` (markdown as `text`, images as `dataBase64`), with `underType`/`underId` (where what has no parent in the import goes) and `existing: skip | overwrite`. `routes-input.ts` holds its Zod input and unpacks it.

- **Planning** (`plan.ts`, pure, `planImport`): a file with Remry front matter (`remry: 1`, from the app's Remry markdown export, `src/lib/doc/CLAUDE.md` § Markdown export) gives its type, id, title, body type, parent and a project's status, a sheet or drawing as its `remry-sheet` / `remry-drawing` fence; any other `.md` is a page titled by its front matter's `title` or file name (a first `# Title` repeating it dropped), under the file beside its folder (`A/B.md` under `A.md`; a folder with none is passed through). Items come out parents first; a parent loop is broken and a repeated id becomes a page of its own. Hidden files, `__MACOSX` and paths climbing out are left out.
- **Placing** (`placeItems` in `operations.ts`): a page goes under its imported parent page, else `under` when it's a page, else the top level; a project likewise with projects; a doc on its imported parent project, else `under` when it holds docs, else it becomes a page. An id already in the notebook (same table) is skipped (what's under it goes beneath it) or, with `overwrite`, gets the import's title and text (a project its name, status and brief); a body type that differs is left and reported.
- **Writing** (`importMarkdown`): refusals come first (no markdown, `under` missing or archived, new drawings past the free ones, checked by the route as `drawingGated` would); then items are made empty, parents first (projects with `allowDuplicate`; a status the project refuses is dropped and reported); then each one's images are stored on it with `storeEditorImage` (`importImagesIn`; a project's become notes, since projects hold no editor images) and its text is saved through `updatePage`/`updateDoc`/`updateProject` after `rewriteImportedText`: images to `storage://` keys or an "Image lost: <name>. Paste it again." note, app links (`/app/wiki/<old id>`, `?doc=<old id>`) and relative `.md` links to items in the import to their new paths, fenced code untouched. After the refusals, anything that fails is a `problem` and the rest go on. The result (`ImportResult`, `$shared/types/import`) lists each item (`created`, `updated`, `skipped`, `top`), the images stored and missing, and the problems.
- `tests/integration/import.test.ts` exports from one notebook and imports into another (with the app's own export planner and ZIP writer), then into the same one.

## Archiving

Person, group, project, goal and page (`ARCHIVABLE_TYPES`) have a nullable `archivedAt`. The helpers are in `_archive.ts`:

- `setArchived(reg, type, id, archived)` backs every `<type>.archive` / `<type>.unarchive` procedure. It's idempotent and keeps the first archive date.
- `archiveWhere(filter)` is the `where` fragment for a list's `archived` input (`exclude`, the default; `only`; `include`). Every top-level `list*` takes one.
- **`ACTIVE`** (`{ archivedAt: null }`) is the `where` fragment for every read that reaches an archivable entity through a relation: a lead and reports (`ORG_PERSON`), person relations, group members and a person's groups, sub-projects, sub-goals, sub-pages, a goal's projects, and relation counts (`_count: { select: { children: { where: ACTIVE } } }`). `relation.forEntity` drops an archived other end, and anything attached to an archived entity, with `loadArchivedIds` + `isArchivedRef`. An archived entity shows only on its own page and in lists asked for archived ones. Kind counts (`groupCount`, `relationCount`) still count archived rows on purpose: they decide whether a kind can be deleted. **`tests/integration/archive-leaks.test.ts`** links an archived entity of each type to active ones and fails if any read returns one; add a new relation read to its `reads`.
- `ensureWritable(reg, entityType, entityId)` / `ensureAllWritable` refuse a write to an archived entity **or to anything attached to it**. Call one in every update, membership change and attached-item create/update/remove, before writing. Types that can't be archived pass. Deletes don't check: deleting an archived entity is allowed.
- `loadArchivedIds` + `notAttachedToArchived(ids)` leave rows attached to archived entities out of cross-entity queries (home feed, open todos, `todo.list`).
- Relations check only the `from` end, so a relation can point at an archived entity (it's hidden from reads, and shows again on unarchive).

Archiving is not a status. `Project.status` is one of six (`proposed committed in-progress blocked done abandoned`, `$shared/utils/project-status`) and separate; don't derive one from the other. `createProject` and `updateProject` map common words onto them (`active` → `in-progress`) and refuse anything else with an error naming the six; the `project_statuses` migration mapped what was stored before, and a unit test keeps its word list in step with the code's.

## Relations and mentions

A `Relation` is a link (`fromType`/`fromId` → `toType`/`toId`) between any two entities, with a `kind` and an optional `note`, unique per pair and kind. Its kinds are fixed in code (`RELATION_LABELS`, `$shared/types/relations`): `RELATED` (no direction, so `findDuplicate` in `relation/operations.ts` also checks the reverse pair), `DEPENDS_ON`, and the derived `MENTIONS`. The ends are polymorphic, so there are no foreign keys; `_entity-cleanup.ts` removes an entity's relations when it's deleted. `relation.forEntity` groups by the label from the asking entity's side, and for a person includes their person relations (items with `personRelation: true`), so the Related sidebar, the focus graph and recall read one list.

### Person relations

Relationships between two people are `person_relation` (`person-relation/operations.ts`, `personRelation.add/update/remove/forPerson`), with real foreign keys: deleting a person deletes their relationships in the database, and a relationship to a missing person or to oneself is refused. There's no history: ending one deletes it.

- **Kinds are data:** `person_relation_kind` (`person-relation-kind/operations.ts`, `personRelationKind.*`), a `label` read from the `from` person and an `inverseLabel` from the `to` person, `symmetric` and `exclusive`. Direction and one-each are set at create; `update` changes labels and order; `delete --moveTo` moves a kind's relationships (not into a one-each kind), dropping any that would repeat one. Modules seed theirs (`ModuleDefinition.personRelationKinds`, through `seedPersonRelationKinds` in `notebook.create` and `setProfile`): org brings `LEAD_OF` ("Lead of" / "Reports to", one each), personal brings partner, parent, sibling, friend and in-law kinds.
- **Symmetric** kinds are stored with the smaller person id first (`orderedEnds`, `$shared/types/person-relations`), so the unique index covers both directions; a trigger refuses a row stored the other way.
- **One each** (`exclusive`): the `to` person has one relationship of the kind at most. `personRelation.add` and `update` replace the old one in the same transaction and return it as `replaced`; a trigger refuses a second one written around the app (the libsql adapter reports a trigger's failure as a foreign key error). A one-each kind forms a tree, so the operations also refuse a loop (`wouldLoop`: someone leading a person above them). SQLite triggers can't recurse, so the loop check is app code.
- **Leads** are `LEAD_OF` person relations; `org_person` keeps only `title`. The org extension reads leads and reports from them and writes `extensions.org.leadId` through `setExclusiveRelation` (`ORG_PERSON` in `modules/person-extensions.ts`), so the org map and `person.update --extensions` work unchanged.
- **Me.** `person.is_me` marks the notebook's owner (`person.setMe`, at most one). `person.list` and `person.get` return `toMe`: each relationship between that person and me, labelled from their side ("Child of", "Reports to"; `relationsToPerson`).

- `MENTIONS` relations are derived. `syncMentions` (`relation/mentions.ts`) runs whenever page, doc or note content is saved. It reads app links with `extractEntityLinks` (`$shared/utils/mentions`, which skips code blocks and uses `parseEntityPath`), keeps the ones whose entity exists, and replaces that source's `MENTIONS` rows. Nothing matches by title, so a rename needs no rescan.
- `relation.add`, `update` and `remove` refuse `MENTIONS`; only the sync writes them.
- Any new content save must call `syncMentions` after it writes.

## Search

`search.query` and `search.recall` (`search/`) read one FTS5 table, `search_index`: a row per entity, note, doc, todo, comment, link and goal check-in, with `entity_type`, `entity_id`, `parent_type`/`parent_id` (what an attachment hangs off), `title` and `body`. It uses the porter tokenizer with diacritics removed, so "leaving" finds "leave" and "cafe" finds "café".

- **Triggers keep it current.** The `add_search_index` migration puts `AFTER INSERT/UPDATE/DELETE` triggers on every indexed table and backfills existing rows. No operation writes to the index, so a new write path needs nothing. `page_chat`, relation notes and tag names aren't indexed.
- **Raw input never reaches `MATCH`.** `buildFtsQuery` (`search/fts-query.ts`) rebuilds the query from its letters and digits: words ANDed with a prefix match, `"phrases"`, `OR`, `-exclude`. `phraseQuery` quotes a name.
- **Filters run in SQL:** types, `within` one entity and its attachments, and hidden ids (archived entities and what's attached to them, from `loadArchivedIds`). Ranking is `bm25` with titles weighted 10×.
- `search.recall` gathers one entity for Claude: the type's own `get`, its attachments (capped, with `truncated`; links carry `syncedAt`, `sourceEditedAt` and `syncSource`, so Claude sees which sources to check and what to compare; its sync doc comes first among its docs, with `isSync`), relations, owned goals and projects, and `unlinkedMentions`, a phrase search for its name that leaves out the entity, what's attached to it, and sources that already link to it (MENTIONS).
- **Indexing a new table or field** takes a new migration: drop and recreate the affected triggers, then `DELETE FROM search_index WHERE entity_type = '<TYPE>'` and backfill with an `INSERT … SELECT`. Add the table to the trigger list in `tests/integration/search.test.ts`, the type to `SEARCH_TYPES` (`$shared/types/search`), and its path to `hitPath`.
- Prisma doesn't know about any of this; see `prisma/CLAUDE.md` § Migrations.

## Notebooks

A notebook is a folder, `<data dir>/Notebooks/<id>/`, holding `notebook.json` (name, profile, createdAt), `working-notes.db` and `files/`. The default notebook is in `<data dir>/settings.json`. The code lives in `src/shared/notebooks/`:

- `id.ts`: `isNotebookId` (1–40 lowercase letters, digits and dashes), `notebookIdFromName`, and `uniqueNotebookId`, the id `notebook.create` makes when none is given: from the name (`notebook` when it has no letters or digits), with `-2`, `-3`… when taken, so it never fails. The app's form doesn't ask for one; an id passed (`--id`) is checked as given. Client-safe.
- `resolve.ts`: `resolveNotebook`, pure. Named on the call (id, or a name matching exactly one notebook), then `REMRY_NOTEBOOK`, then the UI cookie, then the default. An unknown named notebook is an error listing the ones that exist.
- `layout.ts` / `layout.server.ts`: `planLayout` (pure) and `ensureLayout`, which moves a pre-notebooks data directory into `work-work` and makes sure a default exists.
- `store.server.ts`: `NotebookStore`, the raw filesystem reads and writes. `$api/notebook/operations` does the validation and writes the messages.
- `current.server.ts`: `getNotebookStore`, `readNotebooks` and `resolveCurrentNotebook`. Every entry point resolves through these, so the layout is always in place first.
- `handle.server.ts`: `notebookHandle`, which sets `event.locals.notebook` for each request.

There is no `notebook.delete`, on purpose: Claude should never be one tool call away from removing a whole notebook.

`profile` (`work` or `home`; missing reads as `work`) is set by `notebook.create --profile` and `notebook.setProfile`, both of which seed the profile's group and person relation kinds through the `setUpModules` dep.

## Modules

A profile is a list of modules (`MODULES_BY_PROFILE`, `$shared/modules/model`): `work` = `org` + `goals`, `home` = `personal`. `notebookModel(profile)` merges the core with them: entity types shown, nav, person fields, person relation kind seeds, group kind seeds, home widgets, and which module owns a route or procedure.

- **The core never reads module data.** `person` has only name and email; a module's person fields live in its own table and go through its `PersonExtension` (`modules/person-extensions.ts`: `load`, `detail`, `update`, `structuralLinks`). `person.create/update --extensions '{"org":{…}}'` validates each module's patch (`personExtensionsPatch`, `$shared/types/person`), and the route refuses a module the notebook doesn't have.
- **Gate:** `ctx.model` is on the tRPC context; `moduleGate` in `$shared/trpc/init.ts` throws FORBIDDEN, with `notInModelMessage`, for a procedure an absent module owns (`goal.*` in a home notebook). The CLI and MCP keep one tool list.
- **Graph:** `getFocusGraph(reg, model, focus?)` leaves out types the model doesn't show and adds only active modules' person links. A person's groups appear under their kind's name (Team, Family).
- **Adding a module:** a `ModuleDefinition` in `$shared/modules/`, its entry in `MODULES` and a profile; a person extension (and an extension table, its search triggers, and its columns in the `person_search` view) when it adds person fields.

## Groups

`group` rows have a `kind` (a key into `group_kind`: name, plural, `exclusive`). Teams and departments are groups of kind TEAM and DEPARTMENT (exclusive); old `/app/teams/<id>` and `/app/departments/<id>` links parse as GROUP and redirect. `group.addMember` in an exclusive kind removes the person's other membership of that kind in the same transaction and returns `replaced`. `groupKind.update --exclusive true` is refused while someone is in two groups of the kind; `groupKind.delete` while groups use it, unless `moveTo`.

## Wiki pages

A page is a document, a spreadsheet, a drawing or a checklist, with no kinds or fields. Page kinds (`page_kind`, `page.kind`, `page.properties`, `page.query`) were removed in 0.16.42: the `drop_page_kinds` migration writes each page's kind and filled-in values into the top of its text as a list, then drops them. It isn't additive, so an older Remry refuses a notebook that has it.

- **Body type:** `page.body_type`, and `doc.body_type` the same way (`doc_body_type` migration, not additive; `BODY_TYPES`, `asBodyType` and `BODY_NAMES` in `$shared/types/body-types`; `prepareContent`, `isEmptyBody`, `planBodyUpdate`, `linkedText` and `requireDocument` in `src/api/_body.ts`, shared by both: `createPage`, `updatePage`, `addDoc` and `updateDoc` check a body, a type change and a prompt there, so pages and docs refuse the same things in the same words; `bodyMarkdown` in `$shared/utils/body` is the one way a body becomes text), is `doc` (markdown in `content`; body types are named in the short form everywhere, "doc", never "document": `BODY_LABELS`, `BODY_NAMES`), `sheet` (a spreadsheet's JSON in `content`: columns, raw cells and the values they showed; `$shared/utils/sheet`) `drawing` (an Excalidraw drawing's JSON: a skeleton Claude wrote, or the scene the app saved; `$shared/utils/drawing`) or `checklist` (`{"version":1,"items":[{"text","done","href"?}]}`; an item may be written as bare text, stored as not done, and blank ones are dropped; `href` links it to a Remry item, kept as its app path (`checklistHref`: the origin, `notebook` and `open` dropped, a doc's `?doc=` kept), or to a web page, an http or https address (`webHref`; a bare one written as an item is linked and named for its host and path, `webLabel`), also from a string written as a markdown link, and anything else (`javascript:`, `mailto:`) is refused; `$shared/utils/checklist`). A checklist's `linkedText` is its task list (`checklistToMarkdown`), so its items linked to Remry items are its `MENTIONS` (`extractEntityLinks` passes over web links). `prepareContent` validates each and normalises a sheet, drawing or checklist before it's stored; they skip chart validation and images, and only a checklist has mentions (its linked items). `bodyType` changes only while `isEmptyBody`. The search triggers index a sheet's `values`, a drawing's text and a checklist's items' text (`drawing_search` migration, `doc_body_type` for docs, then `checklist_body` for both), not their JSON; a new body type needs its own `WHEN` in the page and doc triggers. A sheet, drawing or checklist page can't be synced (`setSyncPrompt` refuses it, and `planBodyUpdate` refuses turning a synced page into one), and `search.recall` returns each doc's `bodyType` and an excerpt of its text (`bodyMarkdown`).
- **Drawings stay on their own page:** nothing checks a fenced `drawing` block any more (old ones show as a link, see `src/lib/drawing/CLAUDE.md`), and `extractEntityLinks` still reads one as a link, so `syncMentions` keeps its `MENTIONS` backlink. `entity.convert` keeps a sheet or drawing a sheet or drawing between a page and a doc and from a page tree into a project's docs, and refuses a drawing page to a note; `sync.now` and `link.convert` refuse drawings as they do sheets, on pages and docs.
- **Share links** (`drawing/`, the only procedures that reach the network; see `src/lib/drawing/CLAUDE.md`): `drawing.shareLink` (`shareDrawing`, `pageId` or `docId`) encrypts a drawing page's or doc's scene as an `.excalidraw` file (`toExcalidrawFile`, `encryptScene`), stores it through the `ExcalidrawBackend` and returns `https://excalidraw.com/#json=<id>,<key>`; a skeleton not yet laid out by the app is refused (the editor saves the laid-out scene before it shares). `drawing.importLink` (`importShareLink`) checks everything that could refuse first (a link that isn't `#json=`, a `#room=` link, a page or doc (`docId`) that isn't an empty drawing unless `replace`, no title; with `entityType` and `entityId` it makes a drawing doc there), then fetches, decrypts (`decryptScene`, also old zero-IV links) and saves, returning `imagesLeftOut`. Operations take the backend as a parameter; routes pass `excalidrawBackend`, tests a fake.

## Sync docs

A **sync doc** is one write-up an entity keeps in step with its sources. Every entity that can be synced (`SYNC_HOLDERS`, `$shared/utils/file-links`: person, group, project, goal, page) is handled by one domain, `attached/sync/`, the way todos are for every entity: `sync.setPrompt`, `sync.setActive`, `sync.save`, `sync.needed` and `sync.list` (CLI and MCP), with `sync.get`, `sync.request`, `sync.clearError`, `sync.now` and `sync.status` (app-only; `search.recall` gives Claude what `sync.get` does). Each checks `ctx.model.shows(entityType)` itself, since `moduleGate` doesn't read inputs. The data stays on the existing rows (`sync_doc_per_entity` migration, not additive):

- **The text** of a person, group, project or goal is its one **sync doc**: a doc with `doc.sync_holder` set to `<ENTITY_TYPE>:<id>` (`syncHolderKey`, `$shared/utils/sync-state`; unique and nullable, so at most one per entity). A wiki page's is its own content (a **sync page**). `findSyncTarget` (`_last-sync.ts`) finds either.
- **The prompt** (up to 2000 characters, `SYNC_PROMPT_LIMIT`) is `doc.prompt` on the sync doc, or `page.prompt`, and says what Claude takes from each source (the skill's **Sync docs**). `setSyncPrompt` sets it, trimmed. A first one on a person, group, project or goal makes the sync doc, empty, titled "<Name> brief" (`syncDocTitle`, fixed at creation) and sorted first; it's never made by hand (`doc.add` can't). A first one on a page refuses a spreadsheet or drawing page (`requireDocument`). Null or blank clears `prompt`, `sync_holder` and the last sync, leaving an ordinary doc or page, and stops the entity's links being sources. A first prompt is Remry Pro (`src/shared/license/CLAUDE.md`). It isn't indexed for search.
- **The sources** are the entity's own links with `link.sync_source` (`syncSource` on `link.add`, `link.upload` and `link.update`, refused on an entity that isn't in `SYNC_HOLDERS`). `link.list`, `link.find` and `search.recall` return it; `sync.get` lists them as `sources`. `moveLinks` keeps the flag, and clears it when the links go to a doc or note.
- **Read-only in the editor, not to Claude.** A sync or Claude writes the text: `saveSyncText` (`sync.save`, which then records a sync by Claude and, with `diff`, adds a "Sync diff" note on the entity, a bullet per line (`syncDiffNote`), returning its `noteId`; Sync now on its reply), and `doc.update`/`page.update` content and `doc.uploadImage`/`page.uploadImage` called through Claude's tools, all with `{ fromSync: true }`. The tRPC context's `surface` says which: `tool` for the CLI and MCP server (`createNotebookContext`), `app` for the web app (`createContext`), whose editor can't write it. Otherwise `updateDoc` refuses any change to a sync doc (`syncDocReadOnly` says what to do instead), and a new title, type or entity from anyone; `removeDoc` refuses it, and `updatePage` and `uploadPageImage` refuse a sync page's content or type from the app (its title and parent stay editable). `doc.update` and `page.update` have no `prompt`, and refuse one (`refusingPrompt`, `attached/sync/moved-prompt.ts`) rather than let Zod drop it: a Claude session that started before the update still has the old tools, and its MCP server hands the call to the newer `remry` (`cli/newer-install.ts`), so the call would otherwise succeed and change nothing. That error, and the read-only ones, say to start a new session when the sync tools are missing. `doc.list` lists the sync doc first and returns `isSync` with each doc's `prompt`, `lastSync` and `syncNeed`; `doc.get` returns `isSync`.
- **Last sync** (`last_sync` migration; `_last-sync.ts`): `last_sync_at`, `_by` (`APP` | `CLAUDE`, `SYNC_RUNNERS`), `_outcome` (`OK` | `PARTIAL` | `FAILED`, `SYNC_OUTCOMES`) and `_message` on the sync doc or page, read as `lastSync` (`readLastSync`; null when never synced) by `doc.get`, `doc.list`, `page.get` and `sync.get`. Sync now saves it when its job ends (`onFinish`: a failure with its message, a partial sync with the sources it couldn't read). `sync.save`, and `link.markSynced` or `link.add --synced true` on a sync source of a synced entity (`recordClaudeSync`, by link id), save one by Claude (in the routes, so the app's own sync isn't counted twice). `recordSync` keeps the row's `updatedAt`.
- **Triggering a sync** (`sync_request` migration, additive): `sync_requested_at` on the sync doc or page, set by `sync.request` (`requestSync`, the app's "Trigger sync", keeping `updatedAt`; `requested: false` takes it back) and cleared by any sync that ran (`recordSync` with `OK` or `PARTIAL`; a failed one leaves it). The app's own assistant reads only with what it loads, so the request waits for a Claude chat with the user's connectors: the MCP server's instructions tell Claude to call `sync.needed` when a conversation first uses Remry and sync each `requested` one, which `sync.needed` lists first, with its `holder` and `requestedAt`. `doc.list`, `doc.get` and `page.get` return `syncRequestedAt`.
- **Pausing** (`sync_active` migration, additive; `setSyncActive`, `sync.setActive`): `sync_active` on the sync doc or page, true unless paused. Paused, it keeps its prompt, sources, text and last sync, but `loadSyncNeeds` gives it no need, `sync.needed` (even `--all`) leaves it out, and `saveSyncText` (so `sync.save` and Sync now), `startSyncNow` and `sync.request` refuse it with `SYNC_PAUSED`; `recordClaudeSync` doesn't record one. The app sets it with the switch in the Sync section's heading. Pausing takes back a request, keeps `updatedAt`, and survives a prompt edit; clearing the prompt resets it. `entity.convert` carries it between a project's sync doc and a sync page. `doc.get`, `doc.list`, `page.get`, `search.recall`'s `docs` (`syncActive`) and `sync.get` (`active`) return it.
- **Wanting a sync** (`syncNeed`, pure): `requested` (the user asked Claude, above), `never` (sources, no sync yet), `failed` (the last sync failed), `stale` (over `SYNC_STALE_DAYS`, 7, with an outside source; uploaded files alone don't go stale), else null; with no sources it needs nothing. `loadSyncNeeds` reads the entity's source links in one query. `doc.list`, `search.recall`'s `docs` and `sync.get` return it, and `sync.needed` (Claude's to-do list) lists every sync doc and page that wants one, requested first, then failed, leaving out archived pages and docs on archived entities; `--all true` lists the current ones too, last, with `need` null. **`sync.list`** (`attached/sync/list.ts`, `listSyncEntities`) is what the skill's sync runs go through (all of them, or the ones named): every unarchived entity with an active sync that has a prompt, by name, each with its `sync` (prompt, `docId`, `lastSync`, `need`) and its sync sources as `links`. Tracked links that aren't sync sources, paused syncs and archived entities are left out, and types the notebook's modules don't show are filtered in the route.
- **Converting** (`convert/operations.ts`): a synced project becomes a sync page (the sync doc's text after the facts, its prompt and last sync on the page, what's attached to the doc moved to the page, the doc itself not a sub-page), and a sync page becomes a project with a sync doc (titled "<Name> brief"); the links keep their flag. A sync doc can't be converted on its own ("convert its entity, or clear its prompt"), and a sync page made a doc or note drops its prompt, with a warning.
- **The migration isn't additive, on purpose.** A running MCP server doesn't need it to be: it hands every call to the newer installed version (`cli/newer-install.ts`). What it guards is an older version starting fresh against a migrated notebook (a clone not yet pulled, say), which would look for sources on the doc and write prompts the new code ignores; it says "Update Remry" instead.
- **The migration** kept each entity's newest prompted doc (`updated_at`) as its sync doc, moved its links to the entity as sources (merged into a link the entity already had at the same address, keeping the later `synced_at`), cleared the prompt and last sync on the other prompted docs, and marked a sync page's links as sources. SQL can't move files, so a file link it moved still pointed into the doc's folder: `adoptStrayFileLinks` (`attached/link/stray-files.ts`), run by `ensureDatabase` after migrating, copies any file link's file outside its own entity's folder into it, points the link there and deletes the original; once all are in place it does nothing. `doc.prompt`'s column comment and `sync_holder` say the rest.

## Recurring todos

`todo.recurrence` is `WEEKLY | MONTHLY | QUARTERLY | YEARLY` or null. Completing a recurring todo creates the next one (`nextOccurrence` in `$shared/utils/recurrence`, from its `targetDate`, else now) in the same transaction, and moves the recurrence to it, so reopening the old one doesn't make a second.

## Files

`reg.storage` stores bytes under the notebook's `files/<key>` (`~/Library/Application Support/Remry/Notebooks/<id>/files`). Keys don't include the notebook, and the files route reads from the request's notebook. Keys look like `docs/<docId>/file-<uuid>.pdf`, `projects/<id>/file-<uuid>.csv` or `branding/<id>/logo-<uuid>.png`. The storage client rejects keys that resolve outside the files root. Hand clients a URL with `fileUrl(key)` (`$shared/utils/files`), which is served by `src/routes/files/[...key]/+server.ts`.

- **Files as links:** the one way a file is attached. A file uploaded from "+ Add link" on a person, group, project, goal, wiki page or doc (`FILE_LINK_HOLDERS`) is a link (`link.upload`, `uploadLinkFile`, taking `text` for a text file's contents (`textSourceFile`, no base64) or `dataBase64` for any readable file's bytes, exactly one): the file goes in the entity's own folder, `docs/<id>/file-<uuid>.<ext>`, `pages/<id>/…`, `people/<id>/…`, `groups/…`, `projects/…`, `goals/…` (`entityFileFolder`, `$shared/utils/file-links`), and the link row points at it, `url: storage://<key>`, `title` the file's name. Any file Claude can read (`decodeSourceFile`); others are refused. It lists, opens (`linkHref`: the files route) and is removed like any link; removing it deletes the file (only ever one in the entity's own folder), and deleting the entity takes the folder. `link.add` refuses a hand-typed `storage://` address. **Saved text:** `link.text` is a file link's text, so a read needn't open a PDF or image again: a text file's own text, set at upload; a PDF's or image's markdown, set by `link.update --text` (`updateLink`, which refuses it on an outside link; null or blank clears it), by `link.transcribe` (app-only, `transcribeFileLink`, job key `<notebook>/LINK:<id>`, polled with `link.conversion --entityType LINK`), or by `link.convert`, which saves it along with the page and writes a page from it without Claude when it's already there (not for a text file, whose saved text is the raw file, a CSV that still needs Claude to become a page). The prompt (`pdfPrompt`) marks what text can't hold with `[Figure: …]` lines. `link.list` and `link.find` say `hasText` and never return the text. The link search triggers index it after the URL (`link_text_and_source_edited` migration). `link.read` (`readLinkFile`) returns the saved text first (`savedTextOf: pdf | image`), or with `original: true` or none saved, the file: a text file's text (cut at `READ_TEXT_LIMIT`, `truncated`), or an image (up to 5 MB) or PDF (up to 20 MB) as an `attachment` (`mimeType`, `dataBase64`, and `textSaved`), which the MCP server sends as an image part or an embedded PDF resource (`withAttachment` in `cli/mcp-protocol.ts`) rather than base64 in the JSON. `link.convert` and `link.conversion` (`link/convert.ts`, app-only, job key `<notebook>/<TYPE>:<id>`) write the doc or document page from it with the local Claude: they look for `claude` (`findClaude` in `$shared/assist/claude-cli`; without it, `{ started: false, warning }`), then start a background job (`$shared/assist/pdf-converter.server`, named for its first use) that runs `claude -p` in the file's folder with only the Read tool and saves the markdown through `updateDoc` or `updatePage`. A person's, group's, project's or goal's files are kept as they are. A doc's attached PDF (`doc.attachSource`, `doc.convertPdf`, `sourceUrl`) is gone: the `doc_sources_to_links` migration made each one a file link titled "Original.pdf", and the column stays, empty.
- **What Sync now can read, and what it reports.** It runs the assistant on this computer, which reads private pages only through the MCP servers and claude.ai connectors it loads, and loads claude.ai connectors only when it's signed in with the user's Claude account (not an API key) and each is signed in for it. To know what a run gets, the runner starts it exactly as a sync does and reads its `system/init` event (`probeLlm` in `claude-process.server.ts`, `buildProbeArgs` and `parseInitEvent` in `sync-cli.ts`): each server with its status (`connected`, `needs-auth`, `failed`) and `apiKeySource`, stopping it before it asks the model anything (under a second). This matters: started with `--setting-sources ''` (no hooks), it doesn't load plugin servers that `claude mcp list` shows. An older CLI without the event falls back to `claude mcp list`. The result (`ConnectorProbe`) is kept 5 minutes (`connectors`); a run allows only the connected servers (`connectedServers`). `connectorReach` (`$shared/assist/sync-report.ts`, pure) says which sources' tools it can't read privately (`missingConnector`, `$shared/utils/link-source`, which matches a server by name) and why: a connector to sign in (`claude mcp login "<name>"`), one that failed, one it doesn't have, or an API key, which loads none; always ending with "Trigger sync". After a run, `syncReportNote` writes the report from the same: how many sources it read, each it couldn't and why, and that advice. It's the done status's note and the last sync's `message`, and when it read none, the failure. The app shows only a failure: its first line, the rest in the tooltip, dismissed with × (`sync.clearError`, `clearSyncError`, which drops the message and keeps the outcome, so the dot stays red until a sync runs); a partial sync's note is only in the status's tooltip.
- **Sync now** (`api/assist/sync.ts`, `ctx.syncRunner`, `$shared/assist/sync-runner.server`, web app only; `sync.now` and `sync.status`, by the entity, are app-only): rewrites an entity's sync doc or a sync page from the entity's sources with the local `claude`. `startSyncNow` refuses an entity without a prompt, a spreadsheet page and one with no sources, and warns without `claude`; it gives each source in the prompt (`syncPrompt` in `$shared/assist/sync-cli.ts`, pure): an outside link by address (with its `sourceEditedAt`), a file link's saved text inline, or a file with none by name, the run's working directory being the entity's folder, where its uploaded sources are. The runner gets the servers the run will load (above, leaving out Remry's own) and runs `claude -p` with Read, WebFetch and the connected ones allowed by name (`buildSyncArgs`, `dontAsk`: Claude Code takes wildcards only in deny rules) and connector tools named for writing denied (`SYNC_DENIED_TOOLS`). The reply is the new text then a `<!-- sources … -->` block, one line per source, `read <edited time>` or `unread <why>` (`parseSyncReply`, which changes nothing without the block or when nothing was read). The app saves the text and marks each source read synced with its edited time (`saveSyncText`), and reports the rest (`syncReportNote`) as the done status's `message`. One job per entity (`<notebook>/SYNC:<TYPE>:<entityId>`, `syncJobKey`), 15 minutes at most.
- **Page chat** (`api/assist/chat.ts`, `ctx.pageChat`, web app only like the converter): each entity has one saved conversation, a `PageChat` row with the messages as JSON. `chat.send` takes the entity, the page's visible text and the new message; it stores the message and starts a background `claude -p` job (`$shared/assist/page-chat.server`) with the prompt (the page and the last `CHAT_LIMITS.messages` messages) on stdin and no tools. The job appends the reply to the row (`saveChatReply`, a no-op if the chat was cleared meanwhile) before it reads as done. The UI polls `chat.status` with the returned `chatId`, which reports `done` with the reply (or `failed`) once. `chat.get` loads the conversation and whether a reply is still running; `chat.clear` deletes it. Without `claude`, `chat.send` warns and stores nothing. Chatting doesn't check `ensureWritable`: it never changes the entity.
- **Ask** (`api/assist/ask.ts`, `chat.ask`, web app only, gated as `ai`, like `chat.send` and `link.convert`; `sync.now` is gated as `sync`): the ⌘K finder's `/ask`. It turns the question into an any-word search (`askSearchQuery`), takes the top `ASK_LIMITS.sources` index hits with longer snippets (`snippetTokens: 64`), and starts a `claude -p` job through the same `PageChat` with `askPrompt` (`$shared/assist/claude-cli`), which tells Claude to answer once from those hits and link each one by its app path. Its id is `ask-<uuid>`; the UI polls `chat.status` with it. Nothing is stored. Both features run `claude` through `$shared/assist/claude-process.server`.
  - `chat.*` and `link.convert`/`link.conversion` are excluded from the CLI and MCP in `cli/api.ts`.
  - `storage.pathFor(key)` gives the file's path on disk.
- **Which assistant:** the runners don't hard-code `claude`. Each runner's `locate()` is `lookupLlm` (`$shared/assist/llm-choice.server`), which returns the saved default's CLI (with none saved and only one installed, it saves that one), `unchosen` or `missing`. The callers turn that into a reply with `readyLlm` (`api/assist/llm.ts`): `needsChoice` when none is picked, else that provider's install warning. A job carries `llm` (provider and path), and `runLlm` (`claude-process.server.ts`) builds the provider's arguments. For a CLI that takes its prompt only as an argument (Copilot), it writes the prompt to `prompt.md` in a fresh private temp folder and removes it afterwards. On Windows it runs a `.cmd` through `cmd.exe`. `findExecutable` (`find-cli.ts`, pure) also looks in Windows' npm and winget folders. `llm.available` and `llm.setDefault` (in `assist/routes.ts`) are app-only.
- **Editor images:** an image pasted or dropped into a doc or a wiki page's content shows from a `blob:` address until save, when the editor uploads it (`doc.uploadImage`, `page.uploadImage`; `storeEditorImage` in `_images.ts`, under `docs/<id>/` or `pages/<id>/`) and writes `storage://<key>` in its place. Claude uploads one from a chat the same way (both are MCP tools). **Sources** (`_image-source.ts`, `loadImageSource`, shared by every `*.uploadImage`): exactly one of `dataBase64`, `path` (a file on this computer: `~` expanded, absolute, symlinks resolved, a regular file checked through its open handle, under the cap before it's read) or `url` (http or https, 20 s, 3 redirects, the cap checked on `Content-Length` and while streaming); none or two is refused naming all three (`pickImageSource`). Whatever the source, the bytes decide the type (`sniffFileType`), so a `path` can only ever bring in an image. `path` and `url` are for Claude's tools only (`refuseAppSources`: the app, which a tailnet device may drive, sends `dataBase64`). `insert: append | prepend` (with `alt`) also saves the text with the markdown added (`insertImageMarkdown`, pure, through `updateDoc`/`updatePage` with the same `fromSync`), returning `inserted: true`; it's refused before anything is stored on a sync doc or page (that text goes through `sync.save`) and on a sheet, drawing or checklist (`insertRefusal`), and a failed save deletes the stored image. The base64 itself goes through `decodeUpload` (`_uploads.ts`): it takes a `data:` URL and line breaks, refuses text that isn't base64 or bytes that aren't a kind the call accepts (`sniffFileType`: PNG, JPEG, GIF, WebP, PDF), with what to do, and stores the type the bytes are (the `contentType` inputs are optional). An image upload's result carries `markdown` to put in the content. A `blob:` address lasts only as long as its tab, so the editor refuses to save one it can't upload, and `refuseBlobUrls` rejects doc and page content that still holds one. A new doc of any type is made on the server as soon as it's added ("Untitled doc", `EntityDetailPage`'s `handleAddDoc`), so its images upload to it like any doc's; closed untouched (still empty, still that title), it's deleted again. Before 0.16.11 wiki pages saved the `blob:` address itself, so some content still holds dead ones; those would make the page unsaveable, so the editor turns any `blob:` image that was already in the content when it loaded into an italic "Image lost: <name>. Paste it again." on save, and `MarkdownRenderer` shows the same note for a `blob:` image that won't load (`lib/doc/lost-images.ts`, pure). After each save of a doc's or page's text, `tidyEditorImages` moves images no longer in it to the folder's `removed/` (so an undo can bring them back on the next save), and deletes ones that have sat there over a day (`planImageTidy`, pure). Only `image-*` files move; file links' files stay.
- **Moving a doc, and images from elsewhere:** `doc.update --entityType --entityId` moves a doc to a person, group, project or goal (`DOC_HOLDERS`; a wiki page takes no docs, but `entity.convert --to PAGE` turns one into a page), last in its list. It keeps its id, so its `docs/<id>/` folder, links (file links among them) and notes go with it. A sync doc can't move: it belongs to its entity. Before, Claude moved a doc by copying its text into a new doc and deleting the old one, and the copy's images were deleted with the old doc's folder. So every save of doc or page text (`updateDoc`, `createPage`, `updatePage`) also runs `adoptForeignImages`: an image the text shows from another doc's or page's folder (`foreignImagesIn`, pure; it also looks in that folder's `removed/`) is copied into this one's folder and the text points at the copy. It also looks in the trash, so the order of a copy and a delete doesn't matter within a day. One gone for good stays as it is.
- **Branding:** images upload through `branding.uploadImage` (`uploadBrandingImage`: the same sources, PNG or JPEG only, up to 3 MB; base64 with a `contentType` is stored as it always was, by `uploadImage`), which returns a storage key. `branding.update` saves the key and deletes any file it replaces.

## Charts

`createPage` and `updatePage` run `validateChartBlocks` (`$shared/types/charts`) and reject the write if any chart block is invalid. Chart blocks are fenced `chart` code blocks containing JSON:

````markdown
```chart
{
  "type": "bar",
  "title": "Velocity",
  "labels": ["Sprint 1", "Sprint 2", "Sprint 3"],
  "series": [
    { "label": "Committed", "values": [30, 32, 28] },
    { "label": "Delivered", "values": [21, 34, 29] }
  ],
  "min": 0
}
```
````

- `type`: `bar` | `line` | `radar`
- `labels`: 1–100 strings
- `series`: 1–6 series, each with exactly one number per label, an optional `label` and an optional `color` (`#rrggbb`)
- Optional: `title`, `min`, `max`. No other keys are allowed.
- Charts render in brand colours in the editor, in doc, page and note views, and in exported PDFs. A series with a `color` draws its line, bars or area in that colour instead; the others fade from the brand colour.
- Legacy `[chart:key]` tags (`avg_by_section`, `scores:<section>`, `radar:<section>`) render survey sections and are reserved for results imported from form-engine.

## Adding a domain

1. `prisma/schema.prisma` model + `bun run db:migrate --name <change>`
2. `src/api/{domain}/operations.ts` — operations take `reg: Pick<Registry, ...>` first and return `Result`
3. `src/api/{domain}/routes.ts` — Zod inputs, call operations with `ctx.reg`
4. Register the router in `src/shared/trpc/router.ts`
5. Shared interfaces in `src/shared/types/{name}.ts`, components in `src/lib/{domain}/components/`, stores in `src/lib/stores/`
6. Tests: unit tests only for real logic; add to the integration smoke tests if it's a core flow
7. If it's a new entity type:
   - add it to `ENTITY_TYPES` (and `RELATABLE_TYPES` if relations can point at it)
   - add it to `ROUTE_SEGMENTS` and `TYPE_LABELS` in `src/shared/utils/entity.ts`, which drive `entityPath()`, `parseEntityPath()` and `entityTypeLabel()`
   - add a case to `resolveEntityLabel()`
   - call `planEntityCleanup` in its delete
   - add a list + detail page using `EntityDetailPage`, and add it to the `AppShell` nav
