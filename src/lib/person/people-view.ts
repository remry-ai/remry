// The People page's views, chosen by `?view=`: the notebook's sections (the org chart and
// its group kinds), everyone in a table, the focus graph (the home page's), or the work
// each person and group owns. Pure, so the load and the page agree.

export const PEOPLE_VIEWS = ['sections', 'table', 'graph', 'work'] as const;

export type PeopleView = (typeof PEOPLE_VIEWS)[number];

export interface PeopleViewOption {
  readonly id: PeopleView;
  readonly name: string;
}

/** The views this notebook has: owned work needs projects or goals. */
export const peopleViews = (hasWork: boolean): readonly PeopleViewOption[] => [
  { id: 'sections', name: 'Sections' },
  { id: 'table', name: 'Everyone' },
  { id: 'graph', name: 'Graph' },
  ...(hasWork ? [{ id: 'work' as const, name: 'Owned work' }] : [])
];

/** The sections, unless the notebook shows none. */
export const defaultPeopleView = (hasSections: boolean): PeopleView => (hasSections ? 'sections' : 'table');

export const parsePeopleView = (value: string | null, options: readonly PeopleViewOption[], fallback: PeopleView): PeopleView =>
  options.find((o) => o.id === value)?.id ?? fallback;

/** The graph's middle when none is asked for: me, else the first person. */
export const defaultPeopleFocus = (
  persons: readonly { readonly id: string; readonly isMe: boolean }[]
): string | null => (persons.find((p) => p.isMe) ?? persons[0])?.id ?? null;
