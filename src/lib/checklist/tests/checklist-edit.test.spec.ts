import { describe, it, expect } from 'vitest';
import { checklistJson, moveItem, splitNewItems } from '../checklist-edit';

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

describe('moveItem', () => {
  it('moves an item up or down', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('stops at either end and leaves the list as it is when nothing moves', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 5)).toBe(list);
    expect(moveItem(list, 1, 9)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 7, 0)).toBe(list);
  });
});

