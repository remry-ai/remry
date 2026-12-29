import { describe, it, expect } from 'vitest';
import { moveKey, toggleKey } from '../people-sections-edit';

describe('people sections edits', () => {
  it('shows a section at the end, and hides it', () => {
    expect(toggleKey(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleKey(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('moves a section one place, stopping at the ends', () => {
    expect(moveKey(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveKey(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(moveKey(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(moveKey(['a', 'b'], 'b', 1)).toEqual(['a', 'b']);
    expect(moveKey(['a', 'b'], 'x', 1)).toEqual(['a', 'b']);
  });
});
