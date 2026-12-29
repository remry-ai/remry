// What the MCP server tells every client about Remry (`instructions` in its initialize reply):
// the rules that hold whatever tool is called, kept short. Claude Code keeps only the first
// CLIENT_INSTRUCTIONS_LIMIT characters and drops the rest, so all of it fits inside (a unit test
// checks). Guidance for one tool goes in that tool's description, which clients show whole and
// Claude reads as it calls it (the sync run on sync.list, files on link.read, imports on
// link.find); the skill has the full recipes.

/** Where Claude Code cuts the server's instructions. */
export const CLIENT_INSTRUCTIONS_LIMIT = 4096;

const RULES = [
  "Remry holds the user's local notebooks (work, home life, a side project): people and groups, projects, goals, wiki pages (docs, spreadsheets, drawings or checklists), docs, notes, todos, tags and links between them. Each notebook has only the sections the user turned on (notebook_list shows them); tools for the others are refused. Section fields (a title and lead; a birthday) go under `extensions` in person_create and person_update.",
  "Every tool except notebook_* works on one notebook: the default, unless you pass `notebook`. Call notebook_list first; with more than one and no clear choice, ask. Say which notebook you used.",
  "After any write, end your reply with a markdown link to each item you created or changed, by name, every time, even for one small change: each write returns a `url` for it; use it unchanged. A list row has only a `path`: link it as the app address (from a url or app_open) + path + notebook=<id>&open=app.",
  'Find ids with the list and get tools before writing. Never create a second page, goal or project with an existing title; person_create, group_create and project_create refuse a used name: update that one (allowDuplicate only for a confirmed namesake). project_list and goal_list hide closed work unless closed: "include".',
  'Confirm before any delete, remove or detach; offer entity_archive first. Call backup_snapshot before deletes or more than about five writes in one go.',
  "When you start using Remry in a conversation, call sync_needed once and sync each `requested` one now (the user asked in the app), unless they'd rather not.",
  'Links inside content use the bare `path`, never a localhost url: [Garbage bags](/app/wiki/<id>), a doc as <entity path>?doc=<id>, a web page as [Menu](https://…). A checklist item\'s link goes in its href, never as markdown in its text; give an item that needs details or a photo its own sub-page of the checklist (page_create with parentId). relation_add (personRelation_add between people) connects two entities; link_add attaches an outside URL.',
  'To find text, search_query; for "what do I know about X", search_recall (both Remry Pro: without a license, use list and get).',
  "Reach Remry only through these tools: never read its data folder or database, nor ask the user to attach it. Report back by name, not id. Results leave out empty fields. In Claude, the remry skill has the full recipes."
];

export const INSTRUCTIONS = RULES.join(' ');
