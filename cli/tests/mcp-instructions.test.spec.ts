// Claude Code keeps only the first 4096 characters of a server's instructions. Every rule Claude
// must always follow has to sit inside them: before 0.24.5 the rule to link what you changed ran
// past the cut, and the requested-sync and data-folder rules were dropped altogether.

import { describe, it, expect } from 'vitest';
import { CLIENT_INSTRUCTIONS_LIMIT, ESSENTIAL_INSTRUCTIONS, INSTRUCTIONS } from '../mcp-instructions';

const ESSENTIAL_RULES = [
  'Call notebook_list first',
  'After any write, end your reply with a markdown link to each item you created or changed',
  'every create, update and add returns a `url`',
  'Reach Remry only through these tools',
  'Confirm with the user before any delete',
  'call backup_snapshot first',
  'refuse a name already in use',
  'call sync_needed once',
  'search_query',
  'never as markdown in its text',
  'Report back by name, not id'
];

describe('the MCP server instructions', () => {
  it('fit their essentials within what Claude Code keeps', () => {
    expect(ESSENTIAL_INSTRUCTIONS.length).toBeLessThanOrEqual(CLIENT_INSTRUCTIONS_LIMIT);
    expect(INSTRUCTIONS.startsWith(ESSENTIAL_INSTRUCTIONS)).toBe(true);
  });

  it.each(ESSENTIAL_RULES)('keep "%s" inside the first 4096 characters', (rule) => {
    const at = INSTRUCTIONS.indexOf(rule);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at + rule.length).toBeLessThanOrEqual(CLIENT_INSTRUCTIONS_LIMIT);
  });
});
