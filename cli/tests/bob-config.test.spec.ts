import { describe, it, expect } from 'vitest';
import { bobConfigPath, withBobMcpServer, withoutBobMcpServer } from '../bob-config';

const binary = '/data/App/current/remry';
const entry = { command: binary, args: ['mcp'] };
const server = { command: binary, args: ['mcp'] };

describe('bobConfigPath', () => {
  it('is ~/.bob/settings/mcp.json on every platform', () => {
    expect(bobConfigPath({ platform: 'darwin', home: '/Users/me', env: {} })).toBe('/Users/me/.bob/settings/mcp.json');
    expect(bobConfigPath({ platform: 'linux', home: '/home/me', env: {} })).toBe('/home/me/.bob/settings/mcp.json');
    expect(bobConfigPath({ platform: 'win32', home: 'C:\\Users\\me', env: {} })).toBe('C:\\Users\\me\\.bob\\settings\\mcp.json');
  });
});

describe('withBobMcpServer', () => {
  it('adds a stdio server to a missing or empty config', () => {
    for (const existing of [null, '', '  \n']) {
      const result = withBobMcpServer(existing, 'remry', entry);
      expect(result.ok && result.value.change).toBe('added');
      expect(result.ok && JSON.parse(result.value.text)).toEqual({ mcpServers: { remry: server } });
    }
  });

  it('keeps other settings and servers', () => {
    const other = { url: 'https://example.com/mcp', headers: { A: 'b' } };
    const result = withBobMcpServer(JSON.stringify({ mcpServers: { other }, extra: true }), 'remry', entry);
    expect(result.ok && JSON.parse(result.value.text)).toEqual({ mcpServers: { other, remry: server }, extra: true });
  });

  it('reports whether anything changed, keeping what the user added to our entry', () => {
    expect(withBobMcpServer(JSON.stringify({ mcpServers: { remry: server } }), 'remry', entry)).toMatchObject({ ok: true, value: { change: 'unchanged' } });
    const tuned = { ...server, command: '/old/remry', alwaysAllow: ['person_list'], env: { A: '1' } };
    const result = withBobMcpServer(JSON.stringify({ mcpServers: { remry: tuned } }), 'remry', entry);
    expect(result.ok && result.value.change).toBe('updated');
    expect(result.ok && JSON.parse(result.value.text).mcpServers.remry).toEqual({ ...tuned, command: binary });
  });

  it('replaces a remote server of the same name rather than merging into it', () => {
    const remote = { type: 'streamable-http', url: 'https://example.com/mcp' };
    const result = withBobMcpServer(JSON.stringify({ mcpServers: { remry: remote } }), 'remry', entry);
    expect(result.ok && JSON.parse(result.value.text).mcpServers.remry).toEqual(server);
  });

  it('refuses a file it cannot parse rather than overwriting it', () => {
    expect(withBobMcpServer('{ // mine\n "mcpServers": {} }', 'remry', entry).ok).toBe(false);
    expect(withBobMcpServer('[]', 'remry', entry).ok).toBe(false);
    expect(withBobMcpServer('{"mcpServers": 3}', 'remry', entry).ok).toBe(false);
  });
});

describe('withoutBobMcpServer', () => {
  it('removes our server only when it runs this binary', () => {
    const other = { command: 'x', args: [] };
    const result = withoutBobMcpServer(JSON.stringify({ mcpServers: { remry: server, other } }), 'remry', binary);
    expect(result.ok && result.value !== null && JSON.parse(result.value)).toEqual({ mcpServers: { other } });
    for (const existing of [null, '', '{}', JSON.stringify({ mcpServers: { remry: { ...server, command: '/theirs' } } })]) {
      expect(withoutBobMcpServer(existing, 'remry', binary)).toEqual({ ok: true, value: null });
    }
  });

  it('refuses a file it cannot parse', () => {
    expect(withoutBobMcpServer('{nope', 'remry', binary).ok).toBe(false);
  });
});
