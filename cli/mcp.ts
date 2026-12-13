#!/usr/bin/env bun
// Remry MCP server: `remry mcp`. Serves the procedures (cli/api.ts), plus snapshots and
// opening the app, as MCP tools over stdio for Claude desktop Chat, Cowork, Claude Code and the
// ChatGPT desktop app and Codex CLI (`remry connect chatgpt`), IBM Bob (`remry connect bob`)
// and GitHub Copilot CLI (`remry connect copilot`).
// Local only: no network, and it runs with the permissions of whoever starts it.
// The protocol itself is in mcp-protocol.ts.

import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import pluginManifest from '../plugin/.claude-plugin/plugin.json';
import { INSTRUCTIONS } from './mcp-instructions';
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
const { createSnapshot } = await import('../src/shared/backup/snapshot.server');
const { listSnapshots } = await import('../src/shared/backup/snapshots.server');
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

// What every client is told about Remry, the essentials first: cli/mcp-instructions.ts.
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
