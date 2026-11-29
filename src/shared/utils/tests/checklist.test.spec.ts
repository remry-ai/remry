import { describe, it, expect } from 'vitest';
import { checklistHref, checklistProgress, checklistToMarkdown, isEmptyChecklist, parseChecklistContent, readChecklistContent } from '../checklist';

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

describe('linked items', () => {
  it('keep a link to a Remry item as its app path', () => {
    const parsed = parseChecklistContent({
      items: [
        { text: 'Ask Alice', href: 'http://localhost:7369/app/people/p1?notebook=home&open=app' },
        { text: 'Read the plan', href: '/app/projects/pr1?doc=d1' },
        '[Garden](/app/wiki/w1)',
        'Milk'
      ]
    });
    expect(parsed.ok && parsed.value.items).toEqual([
      { text: 'Ask Alice', done: false, href: '/app/people/p1' },
      { text: 'Read the plan', done: false, href: '/app/projects/pr1?doc=d1' },
      { text: 'Garden', done: false, href: '/app/wiki/w1' },
      { text: 'Milk', done: false }
    ]);
  });

  it('refuse a link to anything else, saying what a link must be', () => {
    const outside = parseChecklistContent({ items: [{ text: 'Shop', href: 'https://example.com/x' }] });
    expect(!outside.ok && outside.error.message).toMatch(/items\.0\.href must link to a Remry item, like \/app\/people\/<id>/);
    const markdown = parseChecklistContent({ items: ['[Shop](https://example.com/x)'] });
    expect(!markdown.ok && markdown.error.message).toMatch(/items\.0 is a markdown link that must link to a Remry item/);
  });

  it('write a linked item as a link in the task list', () => {
    const list = { version: 1 as const, items: [{ text: 'Ask Alice', done: true, href: '/app/people/p1' }, { text: 'Milk', done: false }] };
    expect(checklistToMarkdown(list)).toBe('- [x] [Ask Alice](/app/people/p1)\n- [ ] Milk');
  });
});

describe('checklistHref', () => {
  it('is the app path of a Remry link, or null', () => {
    expect(checklistHref('/app/goals/g1')).toBe('/app/goals/g1');
    expect(checklistHref('http://127.0.0.1:5173/app/groups/t1?open=app')).toBe('/app/groups/t1');
    expect(checklistHref('/app/projects/p1?doc=new')).toBe('/app/projects/p1');
    expect(checklistHref('https://example.com/app/people/p1')).toBeNull();
    expect(checklistHref('Milk')).toBeNull();
  });
});
