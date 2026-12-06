// Pure planning for `remry connect bob`: where IBM Bob keeps its global MCP servers
// (`~/.bob/settings/mcp.json`, on every platform, the file `bob mcp add --scope global` writes;
// Bob Shell and the Bob IDE both read it) and how to add or remove the Remry server there.
// Bob reads `{ "mcpServers": { name: { command, args, env?, alwaysAllow?, disabledTools?, … } } }`;
// a stdio server needs no `type`. Its tools ask before each call unless the user lists them in
// `alwaysAllow`, which we leave to them.

import { posix, win32 } from 'node:path';
import { ok, err, type Result } from '../src/shared/utils/result';
import type { AppDirsHost } from '../src/shared/settings/server/app-dirs';
import type { ConfigChange, McpServerEntry } from './desktop-plan';

/** `~/.bob/settings/mcp.json`. Bob has no variable that moves it. */
export const bobConfigPath = (host: AppDirsHost): string => {
  const path = host.platform === 'win32' ? win32 : posix;
  return path.join(host.home, '.bob', 'settings', 'mcp.json');
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** We only write files we can parse as plain JSON. */
const parse = (existing: string, fix: string): Result<Record<string, unknown>> => {
  let config: unknown;
  try {
    config = JSON.parse(existing);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return err(new Error(`Bob's mcp.json isn't plain JSON (${reason}). ${fix}`));
  }
  if (!isObject(config)) return err(new Error(`Bob's mcp.json isn't a JSON object. ${fix}`));
  return ok(config);
};

/** An entry the user made for a remote server under our name: replaced, not merged into. */
const isRemote = (entry: Record<string, unknown>): boolean =>
  'url' in entry || (entry['type'] !== undefined && entry['type'] !== 'stdio');

/**
 * Bob's config with the server running `entry`, keeping everything else, including any
 * settings the user added to our entry (env, alwaysAllow, disabledTools, timeout). Refuses a
 * file it can't parse rather than overwriting it.
 */
export const withBobMcpServer = (
  existing: string | null,
  name: string,
  entry: McpServerEntry
): Result<{ readonly text: string; readonly change: ConfigChange }> => {
  const empty: Record<string, unknown> = {};
  const parsed = existing?.trim()
    ? parse(existing, `Fix it, or add the server with \`bob mcp add --scope global ${name} ${entry.command} -- ${entry.args.join(' ')}\`.`)
    : ok(empty);
  if (!parsed.ok) return parsed;
  const config = parsed.value;
  const servers = config['mcpServers'] ?? {};
  if (!isObject(servers)) return err(new Error("Bob's mcp.json has an mcpServers value that isn't an object. Fix it, then connect again."));

  const previous = servers[name];
  const kept = isObject(previous) && !isRemote(previous) ? previous : {};
  const server = { ...kept, command: entry.command, args: [...entry.args] };
  const change: ConfigChange = previous === undefined ? 'added' : JSON.stringify(previous) === JSON.stringify(server) ? 'unchanged' : 'updated';
  const next = { ...config, mcpServers: { ...servers, [name]: server } };
  return ok({ text: `${JSON.stringify(next, null, 2)}\n`, change });
};

/**
 * Bob's config without our server, when it runs `binary`. Anything else the user registered
 * under that name is theirs, and stays. Null when there's nothing to change.
 */
export const withoutBobMcpServer = (existing: string | null, name: string, binary: string): Result<string | null> => {
  if (!existing?.trim()) return ok(null);
  const parsed = parse(existing, `Remove the "${name}" server with \`bob mcp remove --scope global ${name}\`.`);
  if (!parsed.ok) return parsed;
  const config = parsed.value;
  const servers = config['mcpServers'];
  if (!isObject(servers)) return ok(null);
  const entry = servers[name];
  if (!isObject(entry) || entry['command'] !== binary) return ok(null);
  const { [name]: _removed, ...rest } = servers;
  return ok(`${JSON.stringify({ ...config, mcpServers: rest }, null, 2)}\n`);
};
