// Pure planning for `remry connect copilot`: where GitHub Copilot CLI keeps its MCP servers
// (`mcp-config.json` in its home folder) and how to add or remove the Remry server there.
// Copilot reads `{ "mcpServers": { name: { type, command, args, tools, env? } } }`; `tools`
// is required, and `["*"]` allows every tool the server lists.

import { posix, win32 } from 'node:path';
import { ok, err, type Result } from '../src/shared/utils/result';
import type { AppDirsHost } from '../src/shared/settings/server/app-dirs';
import type { ConfigChange, McpServerEntry } from './desktop-plan';

/** `$COPILOT_HOME/mcp-config.json`, or `~/.copilot/mcp-config.json` on every platform. */
export const copilotConfigPath = (host: AppDirsHost): string => {
  const path = host.platform === 'win32' ? win32 : posix;
  const copilotHome = host.env['COPILOT_HOME'];
  return path.join(copilotHome ? copilotHome : path.join(host.home, '.copilot'), 'mcp-config.json');
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Copilot accepts comments and trailing commas; we only write files we can parse as plain JSON. */
const parse = (existing: string, fix: string): Result<Record<string, unknown>> => {
  let config: unknown;
  try {
    config = JSON.parse(existing);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return err(new Error(`Copilot's mcp-config.json isn't plain JSON (${reason}); it may have comments or trailing commas. ${fix}`));
  }
  if (!isObject(config)) return err(new Error(`Copilot's mcp-config.json isn't a JSON object. ${fix}`));
  return ok(config);
};

/**
 * Copilot's config with the server running `entry`, keeping everything else, including any
 * settings the user added to our entry (env, timeout, a narrower tools list). Refuses a file
 * it can't parse rather than overwriting it.
 */
export const withCopilotMcpServer = (
  existing: string | null,
  name: string,
  entry: McpServerEntry
): Result<{ readonly text: string; readonly change: ConfigChange }> => {
  const empty: Record<string, unknown> = {};
  const parsed = existing?.trim() ? parse(existing, 'Fix it, or add the server with `copilot mcp add`, then connect again.') : ok(empty);
  if (!parsed.ok) return parsed;
  const config = parsed.value;
  const servers = config['mcpServers'] ?? {};
  if (!isObject(servers)) return err(new Error("Copilot's mcp-config.json has an mcpServers value that isn't an object. Fix it, then connect again."));

  const previous = servers[name];
  const kept = isObject(previous) && !('url' in previous) ? previous : {};
  const tools = Array.isArray(kept['tools']) ? kept['tools'] : ['*'];
  const server = { ...kept, type: 'local', command: entry.command, args: [...entry.args], tools };
  const change: ConfigChange = previous === undefined ? 'added' : JSON.stringify(previous) === JSON.stringify(server) ? 'unchanged' : 'updated';
  const next = { ...config, mcpServers: { ...servers, [name]: server } };
  return ok({ text: `${JSON.stringify(next, null, 2)}\n`, change });
};

/**
 * Copilot's config without our server, when it runs `binary`. Anything else the user
 * registered under that name is theirs, and stays. Null when there's nothing to change.
 */
export const withoutCopilotMcpServer = (existing: string | null, name: string, binary: string): Result<string | null> => {
  if (!existing?.trim()) return ok(null);
  const parsed = parse(existing, `Remove the "${name}" server with \`copilot mcp remove ${name}\`.`);
  if (!parsed.ok) return parsed;
  const config = parsed.value;
  const servers = config['mcpServers'];
  if (!isObject(servers)) return ok(null);
  const entry = servers[name];
  if (!isObject(entry) || entry['command'] !== binary) return ok(null);
  const { [name]: _removed, ...rest } = servers;
  return ok(`${JSON.stringify({ ...config, mcpServers: rest }, null, 2)}\n`);
};
