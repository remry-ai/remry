// The app's tRPC procedures, called in-process against a local notebook.
// Shared by the CLI (main.ts) and its MCP server (mcp.ts). Import it only after
// the entry point has changed to the repo directory, because settings resolve paths from there.

import { TRPCError } from '@trpc/server';
import { appRouter } from '$shared/trpc/router';
import { createCallerFactory } from '$shared/trpc/init';
import { createNotebookContext } from '$shared/trpc/context.server';
import { listProcedures, type ProcedureMeta } from '$shared/trpc/meta';
import { resolveCurrentNotebook } from '$shared/notebooks/current.server';
import { notebookFromEnv } from '$shared/notebooks/resolve';
import { closeRegistries } from '$shared/registry.server';

/**
 * Procedures the app uses that the CLI and MCP leave out, so Claude chooses among fewer tools.
 * Every tool's schema is in Claude's context, so each one has to earn its place.
 */
export const APP_ONLY: ReadonlySet<string> = new Set([
  'trpcMeta.list',
  // These run the Claude Code CLI for the web app; from the CLI or MCP, Claude reads the PDF (or the page) itself.
  'link.convert', 'link.conversion', 'link.transcribe', 'chat.get', 'chat.send', 'chat.status', 'chat.clear', 'chat.ask', 'sync.now', 'sync.status', 'sync.request', 'sync.clearError',
  // search.recall gives Claude the same: a sync doc's prompt, lastSync and syncNeed, and the sources (syncSource).
  'sync.get',
  'llm.available', 'llm.setDefault',
  // entity.archive and entity.delete do these for every type.
  ...['person', 'group', 'project', 'goal', 'page'].flatMap((type) => [`${type}.archive`, `${type}.unarchive`, `${type}.delete`]),
  'todo.delete', 'doc.remove', 'note.remove', 'link.remove',
  // The app's delete confirmation; Claude sees what's attached with search.recall.
  'entity.deletePreview',
  // The app's markdown export reads a whole tree with its content; Claude reads pages and docs with their own tools.
  'entity.exportTree',
  // The app's Import popup reads an import before making it; Claude reads the files itself.
  'entity.importPreview',
  // The app's own views: reactions and the home graph.
  'emoji.list', 'emoji.toggle', 'home.graph',
  // The ⌘K finder's list of every doc; Claude finds docs with doc.list on an entity or search.query.
  'doc.titles',
  // A passphrase, recovery key or bucket secret is typed into the app, never passed through a tool.
  'backupCloud.setUp', 'backupCloud.setPassphrase', 'backupCloud.turnOff'
]);

export const procedures: readonly ProcedureMeta[] = listProcedures(appRouter, APP_ONLY);

export interface InputIssue {
  /** Dotted path of the offending field; empty for the input as a whole. */
  readonly path: string;
  readonly message: string;
}

export type CallOutcome =
  | { readonly kind: 'result'; readonly result: unknown; readonly failed: boolean }
  | { readonly kind: 'invalid'; readonly issues: readonly InputIssue[] };

export interface CallOptions {
  /** Notebook id or name. Otherwise REMRY_NOTEBOOK, then the default notebook. */
  readonly notebook?: string;
}

const zodIssues = (error: unknown): readonly InputIssue[] => {
  const issues = (error as { issues?: ReadonlyArray<{ path: readonly (string | number)[]; message: string }> } | undefined)?.issues ?? [];
  return issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
};

/** Calls a procedure by name. Invalid input comes back as issues; an unknown notebook or any other error throws. */
export const callProcedure = async (name: string, input: unknown, options: CallOptions = {}): Promise<CallOutcome> => {
  if (!procedures.some((p) => p.name === name)) throw new Error(`Unknown procedure: ${name}`);

  // Resolved on every call, so a long-running MCP server sees notebook.setDefault.
  const notebook = await resolveCurrentNotebook({ explicit: options.notebook, env: notebookFromEnv(process.env) });
  if (!notebook.ok) throw notebook.error;

  const caller = createCallerFactory(appRouter)(await createNotebookContext(notebook.value));
  const call = name
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], caller) as (value: unknown) => Promise<unknown>;

  try {
    const result = await call(input);
    const failed = result !== null && typeof result === 'object' && 'ok' in result && result.ok === false;
    return { kind: 'result', result, failed };
  } catch (error) {
    const issues = error instanceof TRPCError ? zodIssues(error.cause) : [];
    if (issues.length) return { kind: 'invalid', issues };
    throw error;
  }
};

export const disconnect = (): Promise<void> => closeRegistries();
