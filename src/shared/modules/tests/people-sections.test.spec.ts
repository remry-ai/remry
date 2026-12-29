import { describe, it, expect } from 'vitest';
import { resolvePeopleSections } from '../people-sections';

const kinds = [{ key: 'TEAM', plural: 'Squads' }, { key: 'CLUB', plural: 'Clubs' }];
const predefined = [{ key: 'TEAM', plural: 'Teams' }, { key: 'VENDOR', plural: 'Vendors' }];
const resolve = (shown: readonly string[], hidden: readonly string[]) => {
  const r = resolvePeopleSections({ shown, hidden }, kinds, predefined);
  return { shown: r.shown.map((s) => s.name), hidden: r.hidden.map((s) => s.name) };
};

describe('resolvePeopleSections', () => {
  it('keeps the stored order, with the notebook\'s own names', () => {
    expect(resolve(['CLUB', 'ORG_CHART', 'TEAM'], [])).toEqual({ shown: ['Clubs', 'Org chart', 'Squads'], hidden: ['Vendors'] });
  });

  it('shows a kind added since at the end, and keeps hidden ones hidden', () => {
    expect(resolve(['TEAM'], [])).toEqual({ shown: ['Squads', 'Clubs'], hidden: ['Org chart', 'Vendors'] });
    expect(resolve(['TEAM'], ['CLUB'])).toEqual({ shown: ['Squads'], hidden: ['Org chart', 'Clubs', 'Vendors'] });
  });

  it('leaves out a section whose kind is gone', () => {
    expect(resolve(['GONE', 'VENDOR', 'TEAM'], ['CLUB']).shown).toEqual(['Squads']);
  });
});
