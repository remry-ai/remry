# Remry data model

Everything belongs to one user; there are no accounts, orgs or permissions. Ids are opaque strings. Always look them up; never guess.

## People and groups

| Entity | Fields | Relationships |
|---|---|---|
| **Person** | `name`, `email?`, and each module's fields under `extensions` | Groups through membership (any number, of any kind) |
| **Group** | `kind` (a group kind key), `name`, `description?`, `ownerId?` (the person on our side who looks after it: who manages a vendor, owns a client account; `group.get` returns `owner`, null once they're archived) | Members are People: `group.addMember` / `group.removeMember` / `group.listMembers` |
| **Group kind** | `key` (`TEAM`, `FAMILY`), `name`, `plural`, `exclusive`, `external` | `groupKind.list/get/create/update/delete`. In an **exclusive** kind (DEPARTMENT) a person is in one group at most: `group.addMember` moves them, and `replaced` in the result names the group they left. An **external** kind (VENDOR, CLIENT; SERVICE in a home notebook) is for outside companies: its members are contacts there, kept off the org chart and listed under Outside on the org map |

**Person fields by module.** Write them with `person.create` / `person.update --extensions '{"<module>":{...}}'`; `null` clears one. A module the notebook doesn't use is refused.

| Module (profile) | Fields |
|---|---|
| `org` (work) | `title`, `leadId` (their manager: writing it adds or replaces the `LEAD_OF` person relation to them; `person.get` returns `leadName` and `reports`) |
| `personal` (home) | `birthday` (`1990-05-03`, or `--05-03` without the year), `knownAs` (how you know them) |

- `person.get` returns `groups` (each with `kind` and `kindName`), `ownedGroups` (the groups they own, each with `external`) and `extensions` (each module's data).
- **Me:** `person.setMe --id <id>` (or `null`) marks the notebook's owner, one at most. `person.list` and `person.get` return `isMe` and `toMe`, each relationship between that person and me labelled from their side (`["Child of"]`).
- A work notebook starts with the group kinds TEAM, DEPARTMENT (exclusive), VENDOR and CLIENT (both external; an older notebook may lack them: `groupKind.create --key VENDOR --name Vendor --external true`); a home notebook with FAMILY, FRIENDS and SERVICE (external; `groupKind.create --key SERVICE --name Service --plural Services --external true` where it's missing). Add others with `groupKind.create` when the user agrees.
- Deleting a person removes their memberships and their module data, and clears them as anyone's lead and as any group's owner. Deleting a group kind is refused while groups use it, unless `--moveTo` names another kind.
- A home notebook has no goals (the `goal.*` tools are refused there) and no org fields; the home page lists birthdays in the next 30 days.

## Projects

**Project**: `name`, `description?`, `status?` (one of `proposed` for prospective projects, `committed`, `in-progress`, `blocked`, `done`, `abandoned`; common words map onto these, such as `active` → `in-progress`, `planning` → `committed`, `cancelled` → `abandoned`, and anything else is refused), `startDate?`, `endDate?`, `parentId?` (sub-projects), an owner (`ownerType` `PERSON` or `GROUP` + `ownerId`), and three-point estimates `daysOptimistic?`, `daysLikely?`, `daysPessimistic?`.

- Set `ownerType` and `ownerId` together. Set both to `null` to clear the owner. The owner must exist.
- `project.list` filters by `ownerType` + `ownerId`. It leaves out `done` and `abandoned` projects: pass `--closed only` for just those, or `--closed include` for every status. `project.get` returns the `owner` with its name and path. `project.create` returns `{ id, path }`.
- A parent that would make a loop (a project under its own sub-project) is rejected.

## Goals

**Goal**: `title`, `description?`, an owner (`ownerType` `PERSON` or `GROUP` + `ownerId`; no owner means the whole notebook), `parentId?` (the cascade, e.g. a team's goal under a department's), `period?`, `status`, and an optional metric: `unit?`, `baseline?`, `target?`.

- `period` is `2026`, `2026-H2` or `2026-Q3`: a calendar year, half or quarter. The app reads it as dates (`2026-H2` is 1 Jul to 31 Dec 2026), shows how much of it has gone by, draws a pace line from `baseline` to `target` across it, and flags a goal "Behind pace" when `progress` trails the time elapsed by more than 10 points, or "Period ended" when the period is over and the goal isn't `DONE` or `DROPPED`. The flags are hints; they never change `status`.
- `status` is one of `NOT_STARTED ON_TRACK AT_RISK OFF_TRACK DONE DROPPED` (default `NOT_STARTED`).
- `goal.list` filters by `ownerType` + `ownerId`, `period`, `status`, `parentId` (`null` for top-level goals) and `projectId`. It leaves out `DONE` and `DROPPED` goals unless `--status` names one: pass `--closed only` for just those, or `--closed include` for every status.
- `goal.get` returns the owner, parent, sub-goals, check-ins (newest first), linked projects, `current`, `progress` and `path`. `goal.create` returns `{ id, path }`.
- `current` is the value of the latest check-in that has one. `progress` is 0–1 from `baseline` (0 if unset) to `target`, and `null` until there is a target and a current value. It works for goals where lower is better.
- Owner rules are the same as for projects. A parent that would make a loop is rejected.
- Deleting a goal moves its sub-goals up to its parent, and deletes its check-ins and project links.

**Check-in**: `date` (defaults to now), `value?`, `status?`, `comment?`. It needs at least one of value, status or comment. A status on a check-in also becomes the goal's status. Procedures: `goal.checkIn --goalId`, `goal.removeCheckIn --id`.

**Projects**: a goal links to many projects, and a project to many goals: `goal.addProject` / `goal.removeProject` with `--goalId` and `--projectId`.

## Wiki pages

**Page**: `title`, `bodyType` (`doc`, the default, `sheet`, `drawing` or `checklist`), `parentId?` (the page tree), `content` (markdown for a `doc`; JSON for the others, below), and `prompt?` (a sync page: set with `sync.setPrompt`; its content is then written only by `sync.save`). Pages have no kinds or fields: keep a record's details as a list at the top of its text, or many records of one shape as rows of a spreadsheet page. Procedures: `page.list` (filter `parentId`), `page.get`, `page.create` (returns `{ id, path }`), `page.update`.

- Chart blocks in page content are validated on save (see `references/charts.md`).
- **Spreadsheet pages** (`bodyType: sheet`): `content` is JSON, `{"columns":[{"title":"Item"},{"title":"Cost"}],"data":[["Rent","1200"],["Total","=SUM(B1:B1)"]]}`. Cells are strings (numbers are accepted and stored as text), up to 100 columns and 2000 rows, and a row may be shorter than the column list. A cell starting with `=` is a formula: cells (`B2`) and ranges (`B2:B5`), `+ - * / ^`, `&` (joins text), `%`, comparisons (`= <> < > <= >=`), and SUM, AVERAGE, MIN, MAX, PRODUCT, COUNT, COUNTA, ROUND, ABS, IF, IFERROR, AND, OR, NOT, CONCAT, LEN, UPPER, LOWER, TRIM, TEXT (`=TEXT(B6,"$#,##0.00")`: a number as text in a format code; `0` a digit, `#` one only when needed, `,` thousands, `.` decimals, `%` a percent, other symbols and `"quoted words"` as written; no dates). Typed numbers may carry `$ € £ ¥`, commas and `%` (`$1,200`, `12%` is 0.12). A column can have a `format`, how its numbers show: `{"title":"Monthly","format":{"type":"currency","symbol":"$","decimals":2}}` (`type` is `number`, `currency` with `symbol` `$`, `€`, `£` or `¥`, or `percent`; `decimals` 0–6). It changes only what cells show (in `values`, the app, print and search), never what formulas read, so give money and percent columns a format rather than typing the symbols into every cell. Remry works formulas out itself when the sheet is saved, so `page.get` (and `doc.get`) return `values`, what each cell shows, at once; a formula that fails shows its error code (`#NAME?` for an unknown function, `#DIV/0!`, `#VALUE!` for text in arithmetic, `#CYCLE!` for a cell that refers back to itself, `#ERROR!` for one that can't be read), and the app says why under the sheet. Fix those before telling the user the sheet is done. `page.update --content` replaces the whole sheet, so `page.get` it first and send it back changed. `bodyType` can change only while the page is empty (a document with no text, or a sheet with no filled cells). A sheet's content makes no mentions.
- **Drawing pages** (`bodyType: drawing`): `content` is JSON, a skeleton you write (`{"skeleton":[{"type":"rectangle","id":"a","label":{"text":"Start"}},{"type":"arrow","start":{"id":"a"},"end":{"id":"b"}},…],"layout":"down"}`) or, once the user has edited it in the app, Excalidraw's scene (`{"version":1,"elements":[…]}`). The format and its errors are in `references/drawings.md`. Its text (labels and text elements) is searchable. The page shows it as a picture that opens to edit; it isn't shown inside other text, so link the page from docs and notes (an old ```` ```drawing ```` block shows as a link). Drawings can't be synced, written from a file, or converted to a note; converting a drawing or spreadsheet page to a doc (or a project's doc) keeps its type. An `.excalidraw` file's JSON is accepted as content (pictures left out); `drawing.importLink` and `drawing.shareLink` read and make excalidraw.com share links.
- **Checklist pages** (`bodyType: checklist`): `content` is JSON, `{"items":[{"text":"Milk","done":false},"Eggs"]}`: each item `{"text","done"}`, or its text alone for one not done. An item can link to a person, group, project, goal, wiki page or doc, or to a web page. **The link goes in `href`**, never as markdown in `text`: `{"text":"Ask Alice about music","href":"/app/people/<id>"}` (the item's bare `path`; a doc's is `<entity path>?doc=<id>`) or `{"text":"Dinner menu","href":"https://…"}`. An item's keys are `text`, `done` and `href` only; another key (`url`, `link`) is refused with that said. A Remry link opens with a peek, and the item it links to lists the checklist under Mentioned in; a web link opens in the browser. Only Remry paths and http and https addresses are accepted. (A markdown link or a bare web address written as an item's text is turned into its `href`, but write `href` yourself.) An item that needs details or a photo links to its own sub-page of the checklist (`page.create --parentId <checklist id>`, the photo added with `page.uploadImage`), which keeps the item's text short; see the skill's **Checklists with details**. It's stored as `{"version":1,"items":[{"text","done","href"?}]}`, blank items dropped and each item's text on one line, up to 1000 items of 500 characters. The app ticks, adds, reorders, links and clears items, saving each change, so `page.get` it before `page.update --content`, which replaces the whole list. Its items' text is searchable, and it prints and exports as a task list (`- [x] Milk`). It can't be synced or written from a file; converting it to a doc keeps it a checklist.
- Deleting a page moves its sub-pages up to its parent. A parent that would make a loop is rejected.

## Relations

A relation links two entities, with a `kind` and an optional `note` (up to 1000 characters). Either end is `PERSON`, `GROUP`, `PROJECT`, `GOAL`, `PAGE`, `DOC`, `NOTE` or `TODO`. Procedures: `relation.add` (`fromType`, `fromId`, `toType`, `toId`, `kind`, `note`), `relation.update` (`id`, `kind?`, `note?`), `relation.remove`, `relation.forEntity` (`entityType`, `entityId`).

| Kind | From the `from` side | From the `to` side |
|---|---|---|
| `RELATED` (default, no direction) | Related to | Related to |
| `DEPENDS_ON` | Depends on | Needed by |
| `MENTIONS` (derived) | Mentions | Mentioned in |

Those are the only kinds. Relationships between people are person relations (below).

- Only one relation of each kind can exist between the same two entities (for a kind with no direction, in either direction), and an entity can't relate to itself.
- For a link that's neither ("uses", "replaces"), use `RELATED` with a `note`.
- `relation.forEntity` returns both directions, grouped by the label from that entity's side, and each item has the other entity's name and `path`.
- `project.dependencies` (`--archived`) lists every project-to-project `DEPENDS_ON` link (`fromId` depends on `toId`), every goal–project link, and those goals' status and progress in one call. It feeds the projects page's dependency map (`/app/projects?view=map`).
- **`MENTIONS` is derived.** When a page's, doc's or note's content is saved, each markdown link to an app path (`/app/wiki/<id>`, relative or on the app's loopback address) becomes a `MENTIONS` relation from that page, doc or note to the target. Paths are `/app/people/`, `/app/groups/`, `/app/projects/`, `/app/goals/` and `/app/wiki/`, each followed by the id. Links in code blocks and links to ids that don't exist are ignored. `relation.add`, `update` and `remove` refuse `MENTIONS`.

## Person relations

A relationship between two people, with a `kind` and an optional `note`. Procedures: `personRelation.add` (`fromId`, `toId`, `kind`, `note?`), `personRelation.update` (`id`, `kind?`, `note?`), `personRelation.remove`, `personRelation.forPerson` (`personId`). `relation.forEntity` on a person includes them too. Deleting a person deletes their relationships; ending one deletes it (no history).

Kinds are the notebook's own: `personRelationKind.list` (with their use), `create` (`key`, `label`, `inverseLabel?`, `exclusive?`), `update` (labels and order only), `delete --moveTo <kind>` (moves a used kind's relationships first, not into a one-each kind).

| Seeded kind | From the `from` person | From the `to` person |
|---|---|---|
| `LEAD_OF` (work; one each) | Lead of | Reports to |
| `PARTNER_OF` (home; no direction) | Partner of | Partner of |
| `PARENT_OF` (home) | Parent of | Child of |
| `SIBLING_OF` (home; no direction) | Sibling of | Sibling of |
| `FRIEND_OF` (home; no direction) | Friend of | Friend of |
| `PARENT_IN_LAW_OF` (home) | Parent-in-law of | Child-in-law of |
| `SIBLING_IN_LAW_OF` (home; no direction) | Sibling-in-law of | Sibling-in-law of |

- A kind with **no direction** (leave out `inverseLabel`) is one relationship either way: adding B→A when A→B exists is a duplicate.
- A kind that's **one each** (`exclusive`) allows one relationship at its `to` person: a new `LEAD_OF` to someone replaces their old lead, and the result's `replaced` names it. It forms a tree, so a loop (leading someone above you) is refused.

## Things attached to any entity

These use `entityType` + `entityId`, where `entityType` is `PERSON`, `GROUP`, `PROJECT`, `GOAL` or `PAGE` (also `DOC`, `NOTE`, `TODO`, `LINK`, `TAG`, `COMMENT`, `EMOJI`).

Deleting a person, group, project, goal or page also deletes everything attached to it and its relations, and clears any goal or project owner that pointed at it. Removing a doc, note or todo deletes its relations.

| Entity | Fields | Procedures |
|---|---|---|
| **Note** | `content` (markdown), `parentId?` for a reply | `note.list`, `note.add`, `note.update` |
| **Doc** | `title`, `bodyType` (`doc`, the default, `sheet`, `drawing` or `checklist`: the same content as a page of that type, set on `doc.add --bodyType` or, while empty, `doc.update --bodyType`; `content` (markdown, or a sheet's, drawing's or checklist's JSON), `sortOrder`, `isSync` and `prompt` (the entity's one sync doc, made by `sync.setPrompt`, read-only: only `sync.save` writes it) (files: file links, `link.upload --entityType DOC`) | `doc.list`, `doc.get`, `doc.add`, `doc.update` (also `--entityType --entityId` to move it to a person, group, project or goal, keeping everything attached), `doc.reorder`, `doc.uploadImage` (`--docId` and one of `--path` (a file on this computer, best), `--url` or `--dataBase64`; returns `key` and `markdown`, `![](storage://<key>)`, to put in the content, or with `--insert append|prepend` and `--alt` adds it to the content itself and returns `inserted: true`; `page.uploadImage --pageId` for a wiki page) |
| **Todo** | `title`, `description?`, `status`, `priority` 0–3 (3 is highest), `targetDate?`, `recurrence?` (`WEEKLY MONTHLY QUARTERLY YEARLY`: completing it creates the next one, due one interval after `targetDate`, and returns its id as `nextId`), `completedAt` (set automatically) | `todo.list` (filter `--status`, `--entityType`), `todo.forEntity`, `todo.create`, `todo.update` |
| **Link** | `url`, `title?`, `syncedAt?` (set by `--synced true` on add, or `link.markSynced`), `sourceEditedAt?` (the source's own last-edited time at that sync: `--sourceEditedAt` on add with `--synced true`, or on `link.markSynced`), `hasText` (a file link with saved text), `syncSource` (one of its entity's sync sources: `--syncSource true` on `link.add`, `link.upload` or `link.update`, on a person, group, project, goal or wiki page). A `url` starting `storage://` is a file uploaded to the entity (`title` is its name), stored in the notebook | `link.list`, `link.find` (`--url`, or `--contains` text; returns the entity each match is attached to, with `label` and `path`), `link.add`, `link.upload` (`--entityType PERSON\|GROUP\|PROJECT\|GOAL\|PAGE\|DOC --entityId [--fileName]`, and `--text` (a text file's contents; `--text-file <path>` from the CLI) or `--dataBase64` (any readable file's bytes): a file kept as a link), `link.read` (`--id [--original true]`: a file link's saved text, else its file; `original` always opens the file), `link.update` (`--id [--title] [--text] [--syncSource]`: a file link's saved text, or `--text null` to clear it; whether it's a sync source), `link.markSynced` (`--id [--sourceEditedAt]`) |
| **Tag** | `name` (unique), `color` | `tag.list`, `tag.create`, `tag.delete`; `tag.forEntity`, `tag.attach`, `tag.detach` |
| **Comment** | `content` | `comment.list`, `comment.add`, `comment.remove` |

Todo `status` is one of `PENDING ACTIVE COMPLETE CANCELLED`. `todo.list` returns each todo's `entityLabel` (the person, group or project name) and `entityPath`.

`link.find --url` compares URLs normalized: protocol, `www.`, host case, a trailing slash, the fragment and tracking parameters (`utm_*` and similar) don't matter, but the path's case and other query parameters do. `--contains` matches any part of the URL, ignoring case. Either returns at most 50 links, newest first, leaving out links on deleted entities. Use it to find the entity an imported item (a Linear issue, a Notion page) already lives on. A link with a `syncedAt` is the entity's source: `syncedAt` is when the entity was last brought up to date from it, set to the current time by `link.add --synced true` or `link.markSynced --id <link>`. A plain link (a reference, a dashboard) has none. A link with a `syncedAt` is also a tracked doc: Claude checks it for edits whenever it answers about the entity (the skill's **Tracked docs**), and `search.recall` returns each link's `syncedAt` and `syncSource`. A person, group, project, goal or wiki page with a prompt (`sync.setPrompt`; null clears it) is synced: its sync doc (or the page's content) is kept in sync with its links marked `syncSource`, the prompt saying what to take from each (the skill's **Sync docs**). `search.recall` returns its sync doc (`isSync`, `prompt`, `lastSync`, `syncNeed`) and its sources (links with `syncSource`); `sync.list` lists every unarchived entity with an active sync that has a prompt, with its sync sources (what a sync run checks); `sync.needed` lists every sync doc and page that wants syncing, the ones the user asked Claude for (`requested`) first (`--all true`: every one on an unarchived entity, current ones last with `need` null); `sync.setActive --entityType --entityId --active false|true` pauses or resumes one (paused, it keeps its prompt and sources, `sync.needed` leaves it out and `sync.save` refuses it); `sync.save --entityType --entityId --content [--syncedLinkIds]` writes it.

Docs are for longer reference material (a career plan, an imported PDF). They attach to anything except a wiki page: `doc.add` on a `PAGE` fails, because the page's own `content` is the place for that material. Notes are short, dated observations. Write finished write-ups as docs too.

## Search

| Procedure | Inputs | Returns |
|---|---|---|
| `search.query` | `q` (1–200 chars; words, `"phrase"`, `OR`, `-exclude`), `types?`, `within?` (`{entityType, entityId}`), `includeArchived?`, `limit?` 1–50 | `results`: `entityType`, `entityId`, `name`, `path`, `on` (the entity an attachment hangs off: `entityType`, `entityId`, `name`), `snippet` (matches in `**bold**`), `score` (lower is more relevant) |
| `search.recall` | `entityType` (`PERSON GROUP PROJECT GOAL PAGE DOC NOTE TODO`), `entityId`, `limit?` 1–50 (default 10) | `name`, `path`, `archived`, `entity` (what the type's `get` returns), `notes`, `comments`, `todos` (open only), `docs` (`excerpt` of the start), `links`, `tags`, `relations`, `ownedGoals` (with `latestCheckIn`), `ownedProjects`, `unlinkedMentions` (search results naming it without linking it). Each list is `{items, truncated}` |

Search result types are the entity types plus `GOAL_CHECKIN`, a goal check-in's comment, which opens on its goal. Chats with Claude, relation notes and tag names aren't searched.

## Branding

**Branding**: `name`, colours (`primaryColor`, `accentColor`, `primaryFontColor`, `accentFontColor`, as `#rrggbb`), an optional logo and icon, and `isDefault`. A doc's or page's PDF export uses the default branding unless another is picked. Brandings are managed in the UI; you rarely need to touch them.

## Dates

Pass ISO dates (`2026-10-01` or `2026-10-01T09:00:00Z`). Results come back as ISO strings.

## Archiving

People, groups, projects, goals and pages can be archived: `entity.archive --entityType <TYPE> --id <id>`, and `--archived false` unarchives. Archiving sets `archivedAt`; archiving twice keeps the first date.

- **Hidden:** `person.list`, `group.list`, `project.list`, `goal.list` and `page.list` leave archived entities out. Pass `--archived only` for just the archived ones, or `--archived include` for both. The org map, the home feed, the home focus graph and `todo.list` leave out archived entities and what's attached to them.
- **Still readable:** `get` returns an archived entity with its `archivedAt`, and its docs, notes, todos and relations stay as they were.
- **Read-only:** updates, membership changes, check-ins, goal–project links, and adding, editing or removing docs, notes, todos, links, tags, comments and emoji on an archived entity fail, and the error says to unarchive it first. A relation can point *to* an archived entity (a project that supersedes an archived one) but not start from one.
- **Delete still works** on an archived entity, and removes everything attached to it, as for any delete.

## Deleting

`entity.delete --entityType <TYPE> --id <id>` deletes a person, group, project, goal, page, todo, doc, note or link. Other things have their own: `relation.remove`, `personRelation.remove`, `comment.remove`, `goal.removeCheckIn`, `tag.delete`, and the kinds' `delete --moveTo`.

