import { describe, it, expect } from 'vitest';
import { BOB_TOOL_GROUPS, bobProvider, buildBobArgs, parseBobOutput } from '../providers/bob';
import { claudeProvider } from '../providers/claude';
import { COPILOT_PROMPT, buildCopilotArgs, copilotProvider, linkHosts, parseCopilotOutput } from '../providers/copilot';
import { PROMPT_DIR, notFoundWarning } from '../providers/provider';
import { LLM_PROVIDERS, llmProvider } from '../providers/registry';
import { buildChatArgs, buildClaudeArgs } from '../claude-cli';
import { buildSyncArgs } from '../sync-cli';
import { choiceStatus, lookupFrom } from '../llm-choice';

describe('claudeProvider', () => {
  it('runs claude as before: the file prompt as an argument, chat and sync on stdin', () => {
    expect(claudeProvider.invocation({ kind: 'convert', fileName: 'a.pdf' })).toEqual({ args: buildClaudeArgs('a.pdf') });
    expect(claudeProvider.invocation({ kind: 'chat', prompt: 'hi' })).toEqual({ args: buildChatArgs(), stdin: 'hi' });
    expect(claudeProvider.invocation({ kind: 'sync', prompt: 'p', servers: ['Notion'], hosts: [] })).toEqual({ args: buildSyncArgs(['Notion']), stdin: 'p' });
  });
});

describe('copilotProvider', () => {
  it('puts every prompt in a file and only a short pointer on the command line', () => {
    const chat = copilotProvider.invocation({ kind: 'chat', prompt: 'x'.repeat(100_000) });
    expect(chat.promptFile).toHaveLength(100_000);
    expect(chat.stdin).toBeUndefined();
    expect(chat.args.join(' ').length).toBeLessThan(1000);
    expect(chat.args.slice(0, 2)).toEqual(['-p', COPILOT_PROMPT]);
    expect(COPILOT_PROMPT).toContain(PROMPT_DIR);
    expect(copilotProvider.invocation({ kind: 'convert', fileName: 'scan.pdf' }).promptFile).toContain('./scan.pdf');
  });

  it('denies shell commands and writes, turns off GitHub\'s MCP server, and lets a sync fetch only its links\' hosts', () => {
    const args = buildCopilotArgs({ kind: 'sync', prompt: 'p', servers: [], hosts: ['notion.so', 'linear.app'] });
    expect(args).toEqual(expect.arrayContaining(['-s', '--no-custom-instructions', '--disable-builtin-mcps']));
    const pairs = args.map((a, i) => `${a} ${args[i + 1] ?? ''}`);
    expect(pairs).toEqual(expect.arrayContaining(['--deny-tool shell', '--deny-tool write', '--add-dir ' + PROMPT_DIR, '--allow-url notion.so', '--allow-url linear.app']));
    expect(args).not.toContain('--allow-all-tools');
    expect(buildCopilotArgs({ kind: 'chat', prompt: 'p' })).not.toContain('--allow-url');
    expect(copilotProvider.listServersArgs).toBeNull();
  });

  it('reads the plain reply, without colour codes or a wrapping fence, and refuses an empty one', () => {
    expect(parseCopilotOutput('\u001b[0mHello\n', 'chat')).toEqual({ ok: true, value: 'Hello' });
    expect(parseCopilotOutput('```markdown\n# Title\n```\n', 'convert')).toEqual({ ok: true, value: '# Title' });
    const unreadable = parseCopilotOutput('CANNOT_READ: the file is empty', 'convert');
    expect(!unreadable.ok && unreadable.error.message).toBe("Copilot couldn't read the file: the file is empty Nothing was changed.");
    expect(parseCopilotOutput('  \n', 'chat').ok).toBe(false);
  });

  it('takes each http(s) host of the links once', () => {
    expect(linkHosts(['https://notion.so/a', 'https://notion.so/b', 'http://x.dev/c', 'mailto:a@b.c', 'not a url'])).toEqual(['notion.so', 'x.dev']);
  });
});

describe('bobProvider', () => {
  const disabled = (args: readonly string[]): readonly string[] => args[args.indexOf('--disable-tool-groups') + 1]!.split(',');

  it('runs headless in ask mode with the prompt on stdin, MCP and subagents off', () => {
    const chat = bobProvider.invocation({ kind: 'chat', prompt: 'x'.repeat(100_000) });
    expect(chat.stdin).toHaveLength(100_000);
    expect(chat.promptFile).toBeUndefined();
    expect(chat.env).toEqual({ BOB_SESSION: undefined });
    expect(chat.args.slice(0, 3)).toEqual(['run', '--mode', 'ask']);
    const pairs = chat.args.map((a, i) => `${a} ${chat.args[i + 1] ?? ''}`);
    expect(pairs).toEqual(expect.arrayContaining(['-f json']));
    expect(chat.args).toEqual(expect.arrayContaining(['--disable-mcp', '--disable-subagents']));
    expect(chat.args).not.toContain('--accept-license');
    expect(bobProvider.invocation({ kind: 'convert', fileName: 'scan.pdf' }).stdin).toContain('./scan.pdf');
  });

  it('turns off every tool group a task does not need: none for chat, files to convert, files and web fetch to sync', () => {
    expect(disabled(buildBobArgs('chat'))).toEqual([...BOB_TOOL_GROUPS]);
    expect(BOB_TOOL_GROUPS.filter((g) => !disabled(buildBobArgs('convert')).includes(g))).toEqual(['read']);
    expect(BOB_TOOL_GROUPS.filter((g) => !disabled(buildBobArgs('sync')).includes(g))).toEqual(['read', 'browser']);
    for (const kind of ['chat', 'convert', 'sync'] as const) {
      expect(disabled(buildBobArgs(kind))).toEqual(expect.arrayContaining(['edit', 'execute', 'command', 'mcp', 'subagent', 'mode']));
    }
  });

  it('reads the result line, a wrapping fence and an unreadable file, and says why a run failed', () => {
    const result = (text: string | null) => JSON.stringify({ type: 'result', status: 'success', stats: {}, last_message: text });
    expect(parseBobOutput(`${result('Hello')}\n`, 'chat')).toEqual({ ok: true, value: 'Hello' });
    expect(parseBobOutput(`log line\n${result('```markdown\n# Title\n```')}`, 'convert')).toEqual({ ok: true, value: '# Title' });
    const unreadable = parseBobOutput(result('CANNOT_READ: the file is empty'), 'convert');
    expect(!unreadable.ok && unreadable.error.message).toBe("Bob couldn't read the file: the file is empty Nothing was changed.");
    expect(parseBobOutput(result(null), 'chat').ok).toBe(false);
    const limit = parseBobOutput(`${JSON.stringify({ type: 'error', severity: 'error', message: 'The task reached the maximum of 5 turns.' })}\n${result('')}`, 'chat');
    expect(!limit.ok && limit.error.message).toBe("Bob couldn't reply: The task reached the maximum of 5 turns.");
    const none = parseBobOutput('', 'chat');
    expect(!none.ok && none.error.message).toMatch(/^Bob couldn't reply/);
  });
});

describe('the registry and the choice', () => {
  it('lists every provider once and finds each by id', () => {
    expect(LLM_PROVIDERS.map((p) => p.id)).toEqual(['claude', 'copilot', 'bob']);
    expect(llmProvider('bob')).toBe(bobProvider);
    expect(llmProvider('copilot')).toBe(copilotProvider);
  });

  it('asks before anything is picked when several are installed, and says when the default isn\'t installed', () => {
    const locate = (id: string) => (id === 'copilot' ? 'C:\\npm\\copilot.cmd' : null);
    // Only one installed: it's used without asking.
    expect(lookupFrom(null, locate)).toEqual({ state: 'ready', llm: { provider: 'copilot', path: 'C:\\npm\\copilot.cmd' } });
    expect(lookupFrom(null, () => '/bin/x')).toEqual({ state: 'unchosen' });
    expect(lookupFrom(null, () => null)).toEqual({ state: 'unchosen' });
    expect(lookupFrom('copilot', locate)).toEqual({ state: 'ready', llm: { provider: 'copilot', path: 'C:\\npm\\copilot.cmd' } });
    expect(lookupFrom('claude', locate)).toEqual({ state: 'missing', provider: 'claude' });
    expect(choiceStatus('copilot', locate)).toEqual({
      current: 'copilot',
      providers: [
        { id: 'claude', name: 'Claude Code CLI', installed: false, installHint: claudeProvider.installHint },
        { id: 'copilot', name: 'GitHub Copilot CLI', installed: true, installHint: copilotProvider.installHint },
        { id: 'bob', name: 'IBM Bob Shell', installed: false, installHint: bobProvider.installHint }
      ]
    });
  });

  it('says how to install the missing one', () => {
    expect(notFoundWarning(copilotProvider, 'ask again.')).toMatch(/^Couldn't find the GitHub Copilot CLI \(`copilot`\)\. Install it .* Then ask again\.$/);
  });
});
