import { describe, it, expect } from 'vitest';
import { checklistJson, splitNewItems } from '../checklist-edit';

describe('splitNewItems', () => {
  it('adds one item for one line', () => {
    expect(splitNewItems('  Milk ')).toEqual([{ text: 'Milk', done: false }]);
  });

  it('adds a line each from a pasted list, dropping markers and blank lines', () => {
    expect(splitNewItems('- Milk\n\n* Eggs\r\n1. Bread\n- [x] Butter\n- [ ] Jam\n• Tea')).toEqual([
      { text: 'Milk', done: false },
      { text: 'Eggs', done: false },
      { text: 'Bread', done: false },
      { text: 'Butter', done: true },
      { text: 'Jam', done: false },
      { text: 'Tea', done: false }
    ]);
  });

  it('keeps a number that is part of the item', () => {
    expect(splitNewItems('2 lemons')).toEqual([{ text: '2 lemons', done: false }]);
  });
});

describe('checklistJson', () => {
  it('stores only the text and whether it is done', () => {
    expect(checklistJson([{ text: 'Milk', done: true, id: 3 } as never])).toBe('{"version":1,"items":[{"text":"Milk","done":true}]}');
  });
});
