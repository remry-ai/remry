// The sections of the People page: the org chart, then one per group kind. A notebook
// stores which it shows, in order, and which it hides. Pure.

import type { GroupKindSeed } from './types';

/** The org chart's section key. The others are group kind keys (`TEAM`). */
export const ORG_CHART = 'ORG_CHART';

export interface PeopleSections {
  /** Section keys, in the order the page shows them. */
  readonly shown: readonly string[];
  /** Kinds hidden on purpose. A kind in neither list was added since, and shows at the end. */
  readonly hidden: readonly string[];
}

export interface PeopleSection {
  readonly key: string;
  readonly name: string;
}

type Kind = Pick<GroupKindSeed, 'key' | 'plural'>;

const ORG_CHART_SECTION: PeopleSection = { key: ORG_CHART, name: 'Org chart' };

/**
 * What the People page shows and what it could: the notebook's own kinds and the
 * predefined ones it doesn't have yet (showing one of those adds the kind).
 */
export const resolvePeopleSections = (
  stored: PeopleSections,
  kinds: readonly Kind[],
  predefined: readonly Kind[]
): { readonly shown: readonly PeopleSection[]; readonly hidden: readonly PeopleSection[] } => {
  const own = kinds.map((k) => ({ key: k.key, name: k.plural }));
  const available = [ORG_CHART_SECTION, ...own];
  const isNew = (key: string): boolean => key !== ORG_CHART && !stored.shown.includes(key) && !stored.hidden.includes(key);
  const shown = [
    ...stored.shown.flatMap((key) => available.find((s) => s.key === key) ?? []),
    ...own.filter((s) => isNew(s.key))
  ];
  const missing = predefined.filter((p) => !kinds.some((k) => k.key === p.key)).map((k) => ({ key: k.key, name: k.plural }));
  return { shown, hidden: [...available, ...missing].filter((s) => !shown.some((x) => x.key === s.key)) };
};
