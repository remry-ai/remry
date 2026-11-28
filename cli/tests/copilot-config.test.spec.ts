import { describe, it, expect } from 'vitest';
import { copilotConfigPath, withCopilotMcpServer, withoutCopilotMcpServer } from '../copilot-config';

const binary = '/data/App/current/remry';
const entry = { command: binary, args: ['mcp'] };
const server = { type: 'local', command: binary, args: ['mcp'], tools: ['*'] };

describe('copilotConfigPath', () => {
  it('is ~/.copilot/mcp-config.json, or under COPILOT_HOME', () => {
    expect(copilotConfigPath({ platform: 'darwin', home: '/Users/me', env: {} })).toBe('/Users/me/.copilot/mcp-config.json');
    expect(copilotConfigPath({ platform: 'linux', home: '/home/me', env: { COPILOT_HOME: '/srv/copilot' } })).toBe('/srv/copilot/mcp-config.json');
    expect(copilotConfigPath({ platform: 'win32', home: 'C:\\Users\\me', env: {} })).toBe('C:\\Users\\me\\.copilot\\mcp-config.json');
  });
});

describe('withCopilotMcpServer', () => {
  it('adds a local server allowing every tool to a missing or empty config', () => {
    for (const existing of [null, '', '  \n']) {
      const result = withCopilotMcpServer(existing, 'remry', entry);
      expect(result.ok && result.value.change).toBe('added');
      expect(result.ok && JSON.parse(result.value.text)).toEqual({ mcpServers: { remry: server } });
    }
  });

  it('keeps other settings and servers', () => {
    const other = { type: 'http', url: 'https://example.com/mcp', tools: ['*'] };
    const result = withCopilotMcpServer(JSON.stringify({ mcpServers: { other } }), 'remry', entry);
    expect(result.ok && JSON.parse(result.value.text)).toEqual({ mcpServers: { other, remry: server } });
  });

  it('reports whether anything changed, keeping what the user added to our entry', () => {
    expect(withCopilotMcpServer(JSON.stringify({ mcpServers: { remry: server } }), 'remry', entry)).toMatchObject({ ok: true, value: { change: 'unchanged' } });
    const tuned = { ...server, command: '/old/remry', tools: ['person_list'], env: { A: '1' } };
    const result = withCopilotMcpServer(JSON.stringify({ mcpServers: { remry: tuned } }), 'remry', entry);
    expect(result.ok && result.value.change).toBe('updated');
    expect(result.ok && JSON.parse(result.value.text).mcpServers.remry).toEqual({ ...tuned, command: binary });
  });

  it('refuses a file it cannot parse rather than overwriting it', () => {
    expect(withCopilotMcpServer('{ // mine\n "mcpServers": {} }', 'remry', entry).ok).toBe(false);
    expect(withCopilotMcpServer('[]', 'remry', entry).ok).toBe(false);
    expect(withCopilotMcpServer('{"mcpServers": 3}', 'remry', entry).ok).toBe(false);
  });
});

describe('withoutCopilotMcpServer', () => {
  it('removes our server only when it runs this binary', () => {
    const other = { command: 'x', args: [], tools: ['*'] };
    const result = withoutCopilotMcpServer(JSON.stringify({ mcpServers: { remry: server, other } }), 'remry', binary);
    expect(result.ok && result.value !== null && JSON.parse(result.value)).toEqual({ mcpServers: { other } });
    for (const existing of [null, '', '{}', JSON.stringify({ mcpServers: { remry: { ...server, command: '/theirs' } } })]) {
      expect(withoutCopilotMcpServer(existing, 'remry', binary)).toEqual({ ok: true, value: null });
    }
  });

  it('refuses a file it cannot parse', () => {
    expect(withoutCopilotMcpServer('{nope', 'remry', binary).ok).toBe(false);
  });
});
