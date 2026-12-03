#!/usr/bin/env bun
// Remry MCP server: `remry mcp`. Serves the procedures (cli/api.ts), plus snapshots and
// opening the app, as MCP tools over stdio for Claude desktop Chat, Cowork, Claude Code and the
// ChatGPT desktop app and Codex CLI (`remry connect chatgpt`) and GitHub Copilot CLI
// (`remry connect copilot`).
// Local only: no network, and it runs with the permissions of whoever starts it.
// The protocol itself is in mcp-protocol.ts.

import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import pluginManifest from '../plugin/.claude-plugin/plugin.json';
import {
  PARSE_ERROR,
  handleMessage,
  notebookArgumentSchema,
  resultFromOutcome,
  splitNotebookArgument,
  stringifyTextArguments,
  textResult,
  toolFromProcedure,
  toolName,
  type McpContext,
  type McpTool,
  type ToolResult
} from './mcp-protocol';

const REPO = resolve(import.meta.dir, '..');
const standalone = process.env['REMRY_STANDALONE'] === '1';
if (!standalone) process.chdir(REPO);

// stdout carries protocol messages only. Anything else the app prints goes to stderr.
const writeProtocol = process.stdout.write.bind(process.stdout);
process.stdout.write = ((...args: Parameters<typeof process.stderr.write>) => process.stderr.write(...args)) as typeof process.stdout.write;
console.log = console.info = console.debug = (...args: unknown[]): void => console.error(...args);

// Before anything opens the data directory: an app an older release left running is
// stopped now (and this version's started below), so updating the plugin updates the app.
const { appLinkUrl, currentAppOwner, openApp, restartApp, startOwnApp, stopStaleApp } = await import('./app-launch');
const appOwner = currentAppOwner(REPO);
const staleAppStopped = await stopStaleApp(appOwner).catch((error: unknown) => {
  console.error(error);
  return false;
});

const { procedures, callProcedure, disconnect } = await import('./api');
const { appPageLink, withAppLinks } = await import('./app-links');
const { callInstalled, installedNow, shouldHandOff } = await import('./newer-install');
const { createSnapshot, listSnapshots } = await import('../scripts/backup/snapshot');
const { resolveCurrentNotebook } = await import('../src/shared/notebooks/current.server');
const { notebookFromEnv } = await import('../src/shared/notebooks/resolve');
if (staleAppStopped) void startOwnApp(appOwner).catch((error: unknown) => console.error(error));
// A clone, after a `git pull`: run setup again for the new version, and restart an app running
// the old one. The desktop app's binary has no clone, and replaces an older app itself
// (stopStaleApp above). Not under APP_ENV=test, where setup would touch the real Claude config and PATH.
if (process.env['APP_ENV'] !== 'test' && !appOwner.standalone) {
  const { checkVersions } = await import('./version-check');
  const { isPortListening } = await import('../scripts/backup/port');
  void checkVersions({
    version: pluginManifest.version,
    repoDir: REPO,
    appRunning: () => isPortListening(appOwner.port),
    restartApp: () => restartApp(appOwner),
    log: (message) => console.error(message)
  }).catch((error: unknown) => console.error(error));
}
// Hourly snapshots while Claude has the server open, on every platform (see scripts/backup/schedule.ts).
const { startBackupSchedule } = await import('../scripts/backup/schedule');
startBackupSchedule((message) => console.error(message));

const INSTRUCTIONS = [
  "Remry holds the user's local notebooks. Each notebook (for example work, home life, or a personal project) has its own people and groups (group_*; a group has a kind the notebook defines: Team, Department, Family, Friends), projects, and what its profile's modules add: a work notebook has the org chart (a person's title and lead) and goals with check-ins; a home notebook has birthdays and how you know someone. Module fields go under `extensions` in person_create and person_update. A notebook also has wiki pages (docs, spreadsheets, drawings or checklists, in a page tree), relations between entities (relation_*: related to, depends on), relationships between people (personRelation_*, of kinds the notebook defines with personRelationKind_*: Lead of / Reports to, Parent of / Child of, Partner of, Friend of; a person's lead is a LEAD_OF relationship, and adding one replaces their old lead), one person marked as the user (person_setMe; person_list shows how each person relates to them in `toMe`), notes, docs, recurring todos and tags.",
  "Every tool except notebook_* works on one notebook: the default, unless you pass `notebook` (an id or name). Call notebook_list first. If there is more than one notebook and the user hasn't made clear which one they mean, ask. Say which notebook you read or wrote.",
  'Each tool is one procedure: person_create is person.create. Find ids with the list and get tools before writing, and never create a second goal or page with an existing title. project_list and goal_list leave out closed work (projects done or abandoned, goals done or dropped): pass closed: "include" for every status, as when checking a goal title is free, or closed: "only" for just those. person_create, group_create and project_create refuse a name already in use and name the existing one: update that one, and pass allowDuplicate only when the user confirms it is a namesake.',
  'To find anything by what it says (notes, docs, wiki pages, todos, comments, names), call search_query. For "what do I know about X", call search_recall with the entity: it returns its notes, todos, docs, links, tags, relations, owned goals and projects, and text elsewhere that names it without linking it. Both need Remry Pro; without a license they say so, and then you answer with the list and get tools instead.',
  'Archive with entity_archive and delete with entity_delete, for every type. Offer to archive before deleting. Confirm with the user before any delete, remove or detach tool, and call backup_snapshot first before deletes or more than about five writes in one go.',
  'To show the user something in the app, call app_open and give them the link.',
  'Links you write inside content use the item\'s bare `path` from a get, list, create or search result, never its localhost url: in markdown, [Garbage bags](/app/wiki/<id>) (a doc is <entity path>?doc=<id>), and a web page as [Menu](https://…). In a checklist (bodyType checklist) a link goes in the item\'s href, never as markdown in its text: {"text":"Ask Alice","href":"/app/people/<id>"} or {"text":"Menu","href":"https://…"}; an item\'s keys are text, done and href, and its text stays short: an item that needs details or a photo gets its own sub-page of the checklist page (page_create with parentId, the photo added with page_uploadImage), and the item\'s href is that page\'s path. To connect two entities themselves, use relation_add (personRelation_add between two people); link_add only attaches an outside URL to an entity. ' +
  'After any write, end your reply with a markdown link to each item you created or changed, every time, even for one small change; a reply that only says it\'s done leaves the user hunting for it. Every get, create, update and add returns a `url` beside its `path` for the item it changed (a doc\'s opens the doc on its entity, a todo\'s its popup, a note\'s, link\'s or check-in\'s its entity): use it unchanged. It has the notebook and open=app, for example http://localhost:7369/app/people/<id>?notebook=<id>&open=app. Rows of a list and items nested in a result have only a `path`, and some items have none (a doc is its entity\'s path with ?doc=<id>; a todo is /app/todos?popup=todo&todo=<id>; notes, tags and relations link to their entity): build those links the same way, the app address (scheme, host and port, from another url or app_open), then the path, with notebook=<notebook id>&open=app at the end of the query. open=app shows the page in the Remry desktop app when it\'s installed, and in the browser otherwise.',
  'Results leave out fields that are empty: a missing field is null or an empty list.',
  'When bringing in items from another tool (Linear, Notion, Jira), call link_find with the item URL first and update the entity it finds; attach a link to the source on anything you create.',
  "A link whose url starts storage:// is a file uploaded to that entity: read it with link_read, which returns its saved text when it has some (hasText). Read the original (original: true) only when the question is about what text can't hold (a chart, the layout, handwriting, a [Figure: …] line) or the user points you at the file. A PDF or image read with textSaved false: after reading it, save its text with link_update so later reads skip the file.",
  "The user can ask in the Remry app for a sync doc to be synced by their assistant, since the app's own assistant lacks your connectors. When you start using Remry in a conversation, call sync_needed once: for each one marked `requested`, tell the user and sync it now (read its sources with your connectors, then sync_save with the sources you read), unless they'd rather not.",
  "When the user asks you to sync, all of them (\"run the Remry sync\", \"sync docs\", \"sync everything\", a scheduled sync) or some (\"sync these docs\", \"sync the Checkout brief\"), go through every unarchived entity with an active sync that has a prompt (or just the ones named), not just the ones due: call sync_list (with the notebook), then check every source of every row for edits since its sourceEditedAt, whatever `need` says. Where a source changed what the prompt covers, rewrite the sync doc with sync_save, passing `diff` (one short line per change; it adds the \"Sync diff\" note on the entity), and link_markSynced each link you checked. Then report in markdown: a heading, a sentence or two on what the changes mean (not what you did), a section per changed entity titled with a link to it in Remry, each changed source as a bullet linking to the source with its changes nested under it, then one line listing the entities with nothing to sync and one for those skipped, with why. Source links go in the chat only, not in the note. sync_needed lists only the ones due, so an empty sync_needed never means there's nothing to sync. When sync_list is empty, or an entity the user named has no prompt, they haven't set a sync up yet: explain in a sentence what one is and offer to make one (sync_setPrompt with what to take from each source, the sources linked with syncSource), rather than reporting that there's nothing to sync; in a scheduled run, just say there are no syncs yet and how to start one.",
  "Before re-reading a synced link's source, compare the source's own last-edited time with the link's sourceEditedAt: when it's no later, nothing changed, so call link_markSynced with that time and don't read the source.",
  "Reach Remry only through these tools. Never read its data folder (~/Library/Application Support/Remry on macOS, %LOCALAPPDATA%\\Remry on Windows) or database directly, and don't ask the user to attach that folder: a sandbox such as Cowork's can't see it, and the database must not be opened from two places at once.",
  'Report back by name, not id. In Claude, the remry skill has the full rules and recipes; other clients (ChatGPT, Codex) have only these instructions and the tool descriptions, so check a tool\'s inputs with its schema before calling it.'
].join(' ');

const extraTools: readonly McpTool[] = [
  {
    name: 'backup_snapshot',
    description: 'Takes a snapshot of one Remry notebook now (the default unless you pass `notebook`), kept on this computer. Do this before deleting anything or making more than about five changes in one go.',
    inputSchema: {
      type: 'object',
      properties: {
        reason: { type: 'string', minLength: 1, maxLength: 200, description: 'Why, for example "before merging duplicate people"' },
        notebook: notebookArgumentSchema
      },
      required: ['reason'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  {
    name: 'backup_list',
    description: "Lists a Remry notebook's snapshots with their reasons and counts. Only the user restores one, with `remry backup restore <id> --notebook <notebook>` while the app is closed.",
    inputSchema: { type: 'object', properties: { notebook: notebookArgumentSchema }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  },
  {
    name: 'app_open',
    description: "Starts the Remry app on this computer if it isn't running, and returns its address, opening the given notebook (or the default). Give the user the link. The app keeps running afterwards.",
    inputSchema: { type: 'object', properties: { notebook: notebookArgumentSchema }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  {
    name: 'app_restart',
    description: "Stops the Remry app on this computer, whatever version is running, and starts it again, then returns its address for the given notebook (or the default). Use it when the user asks to restart the app, or when it's stuck or showing an old version. Nothing is lost: data lives in the notebook, not the app.",
    inputSchema: { type: 'object', properties: { notebook: notebookArgumentSchema }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }
];

const procedureByTool = new Map(procedures.map((p) => [toolName(p.name), p.name]));
const schemaByTool = new Map(procedures.map((p) => [toolName(p.name), p.inputSchema]));

const callExtraTool = async (name: string, args: Readonly<Record<string, unknown>>, notebookName: string | undefined): Promise<ToolResult> => {
  const notebook = await resolveCurrentNotebook({ explicit: notebookName, env: notebookFromEnv(process.env) });
  if (!notebook.ok) return textResult(notebook.error.message, true);
  const id = notebook.value.id;

  if (name === 'app_open') {
    const launched = await openApp(appOwner);
    return textResult({ url: appLinkUrl(id, appOwner.port), notebook: id, started: launched.started, restarted: launched.restarted });
  }
  if (name === 'app_restart') {
    try {
      const { stopped } = await restartApp(appOwner);
      return textResult({ url: appLinkUrl(id, appOwner.port), notebook: id, restarted: stopped, started: !stopped });
    } catch (error) {
      return textResult(error instanceof Error ? error.message : String(error), true);
    }
  }
  if (name === 'backup_snapshot') {
    const reason = typeof args['reason'] === 'string' ? args['reason'].trim() : '';
    if (!reason) return textResult('Invalid input:\n  reason: Required', true);
    const outcome = await createSnapshot({ notebook: id, force: true, reason });
    return textResult({ notebook: id, status: outcome.status, id: outcome.snapshot?.id ?? null, pruned: outcome.pruned.length });
  }
  const snapshots = await listSnapshots(id);
  return textResult({
    notebook: id,
    snapshots: snapshots.map((s) => ({ id: s.id, createdAt: s.manifest.createdAt, reason: s.manifest.reason, counts: s.manifest.counts }))
  });
};

const callTool = async (name: string, rawArgs: Readonly<Record<string, unknown>>): Promise<ToolResult> => {
  const split = splitNotebookArgument(rawArgs);
  if ('error' in split) return textResult(`Invalid input:\n  notebook: ${split.error}`, true);

  if (extraTools.some((t) => t.name === name)) return callExtraTool(name, split.args, split.notebook);
  const procedure = procedureByTool.get(name);
  if (!procedure) return textResult(`Unknown tool: ${name}`, true);
  // Remry updated while this server ran: the newer version runs the call (cli/newer-install.ts),
  // since it may have migrated the notebook past what this version's queries know.
  const args = stringifyTextArguments(split.args, schemaByTool.get(name));
  const installed = await installedNow({ standalone: appOwner.standalone, repoDir: REPO }).catch(() => null);
  const outcome = installed && shouldHandOff(pluginManifest.version, installed.version)
    ? await callInstalled(installed, procedure, args, split.notebook)
    : await callProcedure(procedure, args, { notebook: split.notebook });
  if (outcome.kind !== 'result' || outcome.failed) return resultFromOutcome(outcome);
  // A full link beside each app path (cli/app-links.ts), in the notebook the call used.
  const notebook = await resolveCurrentNotebook({ explicit: split.notebook, env: notebookFromEnv(process.env) });
  if (!notebook.ok) return resultFromOutcome(outcome);
  const result = withAppLinks(outcome.result, (path) => appPageLink(path, notebook.value.id, appOwner.port));
  return resultFromOutcome({ ...outcome, result });
};

const ctx: McpContext = {
  info: { name: 'remry', version: pluginManifest.version, instructions: INSTRUCTIONS },
  tools: [...procedures.map(toolFromProcedure), ...extraTools],
  callTool
};

const send = (message: unknown): void => {
  writeProtocol(`${JSON.stringify(message)}\n`);
};

const inFlight = new Set<Promise<void>>();

const receive = async (line: string): Promise<void> => {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'Parse error' } });
    return;
  }
  const response = await handleMessage(message, ctx);
  if (response) send(response);
};

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  if (!line.trim()) return;
  const task: Promise<void> = receive(line)
    .catch((error: unknown) => console.error(error))
    .finally(() => inFlight.delete(task));
  inFlight.add(task);
});
lines.on('close', () => {
  void Promise.allSettled(inFlight)
    .then(() => disconnect())
    .finally(() => process.exit(0));
});
