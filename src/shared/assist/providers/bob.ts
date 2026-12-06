// IBM Bob Shell (`bob run`): install it with `npm install -g @ibm/bob`, then run `bob` once to
// sign in and accept IBM's license (a headless run refuses until then; we never accept it for
// the user). The prompt goes on stdin, which `bob run` reads to the end; the reply is one JSON
// `result` line (`-f json`), after any `error` lines.
//
// Only reading, every time. A headless run approves every tool it has, so the tools are cut
// down instead: the read-only `ask` mode, and every tool group the task doesn't need turned off
// by name (`--disable-tool-groups`), so a custom mode the user called `ask` can't add any back.
// Chat has no tools; convert reads files (the file's folder is the workspace); sync reads and,
// where the user turned on Bob's web fetch, fetches pages. MCP servers and subagents are off, so
// a source only a connector can read comes back unread.

import { ok, err, type Result } from '$shared/utils/result';
import { FENCED, UNREADABLE_MARKER, pdfPrompt } from '../claude-cli';
import type { LlmInvocation, LlmProvider, LlmTask } from './provider';

/** Every tool group Bob 2.x has (`command` is the old name of `execute`). */
export const BOB_TOOL_GROUPS = [
  'read',
  'edit',
  'execute',
  'command',
  'browser',
  'mcp',
  'skill',
  'todo',
  'artifact',
  'subtask',
  'subagent',
  'mode',
  'plan'
] as const;

type BobToolGroup = (typeof BOB_TOOL_GROUPS)[number];

/** The groups each task keeps: `read` is files, `browser` is web fetch. */
const KEPT: Readonly<Record<LlmTask['kind'], readonly BobToolGroup[]>> = {
  chat: [],
  convert: ['read'],
  sync: ['read', 'browser']
};

/** Set by a Bob session for its children: unset, so an app a Bob session started can still run Bob. */
export const BOB_SESSION_ENV = 'BOB_SESSION';

export const buildBobArgs = (kind: LlmTask['kind']): readonly string[] => [
  'run',
  '--mode',
  'ask',
  '-f',
  'json',
  '--disable-mcp',
  '--disable-subagents',
  '--disable-tool-groups',
  BOB_TOOL_GROUPS.filter((group) => !KEPT[kind].includes(group)).join(','),
  '--log-level',
  'error'
];

const promptOf = (task: LlmTask): string => {
  if (task.kind === 'convert') return pdfPrompt(task.fileName);
  if (task.kind === 'chat') return task.prompt;
  return [
    task.prompt,
    '',
    "You have no connectors here, at most web fetch: a source you can't fetch is unread, with the reason."
  ].join('\n');
};

export const bobInvocation = (task: LlmTask): LlmInvocation => ({
  args: buildBobArgs(task.kind),
  stdin: promptOf(task),
  env: { [BOB_SESSION_ENV]: undefined }
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The JSON objects on stdout, one per line; anything else (a stray log line) is skipped. */
const events = (stdout: string): readonly Record<string, unknown>[] =>
  stdout.split('\n').flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return [];
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? [parsed] : [];
    } catch {
      return [];
    }
  });

/** Reads `bob run -f json` stdout into the reply's text, or an error to show the user. */
export const parseBobOutput = (stdout: string, kind: LlmTask['kind']): Result<string> => {
  const all = events(stdout);
  const result = all.find((event) => event['type'] === 'result');
  const errors = all
    .filter((event) => event['type'] === 'error' && typeof event['message'] === 'string')
    .map((event) => String(event['message']).trim());
  if (result === undefined || result['status'] !== 'success') {
    const reason = errors.join(' ') || (result === undefined ? "its reply wasn't the JSON the app expected" : String(result['status']));
    return err(new Error(`Bob couldn't reply: ${reason}`));
  }
  const text = typeof result['last_message'] === 'string' ? result['last_message'].trim() : '';
  if (text === '') return err(new Error(errors.length > 0 ? `Bob couldn't reply: ${errors.join(' ')}` : 'Bob sent an empty reply.'));
  if (kind !== 'convert') return ok(text);
  const markdown = (FENCED.exec(text)?.[1] ?? text).trim();
  if (markdown.startsWith(UNREADABLE_MARKER)) {
    const reason = markdown.slice(UNREADABLE_MARKER.length).trim();
    return err(new Error(`Bob couldn't read the file${reason ? `: ${reason}` : '.'} Nothing was changed.`));
  }
  return ok(markdown);
};

export const bobProvider: LlmProvider = {
  id: 'bob',
  name: 'Bob',
  product: 'IBM Bob Shell',
  binary: 'bob',
  installHint: 'Install it (`npm install -g @ibm/bob`) and run `bob` once to sign in and accept its license.',
  invocation: bobInvocation,
  parse: parseBobOutput,
  probeArgs: null,
  parseProbeLine: () => null,
  listServersArgs: null,
  parseServers: () => []
};
