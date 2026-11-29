import { describe, it, expect } from 'vitest';
import { checklistProgress, checklistToMarkdown, isEmptyChecklist, parseChecklistContent, readChecklistContent } from '../checklist';

describe('parseChecklistContent', () => {
  it('reads items as objects or bare text, and drops blank ones', () => {
    const parsed = parseChecklistContent('{"items":[{"text":" Milk ","done":true},"Eggs",{"text":"Bread"},"  "]}');
    expect(parsed.ok && parsed.value).toEqual({
      version: 1,
      items: [{ text: 'Milk', done: true }, { text: 'Eggs', done: false }, { text: 'Bread', done: false }]
    });
  });

  it('takes an object as well as its JSON, and an empty string as an empty list', () => {
    expect(parseChecklistContent({ items: ['Tea'] }).ok).toBe(true);
    const empty = parseChecklistContent('  ');
    expect(empty.ok && empty.value).toEqual({ version: 1, items: [] });
  });

  it('keeps an item on one line', () => {
    const parsed = parseChecklistContent({ items: ['Oat\nmilk'] });
    expect(parsed.ok && parsed.value.items[0]!.text).toBe('Oat milk');
  });

  it('says what is wrong, with an example', () => {
    const notJson = parseChecklistContent('- [ ] Milk');
    expect(!notJson.ok && notJson.error.message).toMatch(/checklist content: invalid JSON.*\{"items"/);
    const wrong = parseChecklistContent({ items: [{ text: 'Milk', checked: true }] });
    expect(!wrong.ok && wrong.error.message).toMatch(/checklist content: items\.0/);
    const noItems = parseChecklistContent({ rows: [] });
    expect(noItems.ok).toBe(false);
  });

  it('reads anything unreadable as an empty list', () => {
    expect(readChecklistContent('nope').items).toEqual([]);
  });
});

describe('checklistToMarkdown', () => {
  it('writes a task list, its text kept as text', () => {
    const list = { version: 1 as const, items: [{ text: 'Milk', done: true }, { text: '#2 pencils [x2]', done: false }] };
    expect(checklistToMarkdown(list)).toBe('- [x] Milk\n- [ ] \\#2 pencils \\[x2\\]');
  });
});

describe('checklist progress', () => {
  it('counts what is done and knows an empty list', () => {
    const list = { version: 1 as const, items: [{ text: 'A', done: true }, { text: 'B', done: false }] };
    expect(checklistProgress(list)).toEqual({ done: 1, total: 2 });
    expect(isEmptyChecklist(list)).toBe(false);
    expect(isEmptyChecklist({ version: 1, items: [] })).toBe(true);
  });
});
