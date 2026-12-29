import { describe, it, expect } from 'vitest';
import { defaultPeopleFocus, defaultPeopleView, parsePeopleView, peopleViews } from '../people-view';

describe('parsePeopleView', () => {
  const parse = (value: string | null, hasWork = true, hasSections = true) =>
    parsePeopleView(value, peopleViews(hasWork), defaultPeopleView(hasSections));

  it('opens on the sections, or on everyone when none are shown', () => {
    expect(parse(null)).toBe('sections');
    expect(parse(null, true, false)).toBe('table');
  });

  it('keeps an asked-for view and ignores one it doesn\'t have', () => {
    expect(parse('graph')).toBe('graph');
    expect(parse('work')).toBe('work');
    expect(parse('work', false)).toBe('sections');
    expect(parse('map')).toBe('sections');
  });
});

describe('defaultPeopleFocus', () => {
  it('centres on me, else the first person, else nobody', () => {
    expect(defaultPeopleFocus([{ id: 'a', isMe: false }, { id: 'b', isMe: true }])).toBe('b');
    expect(defaultPeopleFocus([{ id: 'a', isMe: false }])).toBe('a');
    expect(defaultPeopleFocus([])).toBeNull();
  });
});
