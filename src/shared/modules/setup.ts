// What a notebook is set up with: the pages it has on, and its People sections. The Work
// and Home presets fill in the New notebook form and are never stored.

import { ORG_CHART, type PeopleSections } from './people-sections';
import { PAGE_IDS, type PageId } from './types';

export interface NotebookSetup {
  /** The pages it has on, of the ones that can be turned off. */
  readonly pages: readonly PageId[];
  readonly people: PeopleSections;
}

export interface SetupPreset {
  readonly id: string;
  readonly name: string;
  readonly pages: readonly PageId[];
  readonly people: readonly string[];
}

const WORK: SetupPreset = { id: 'work', name: 'Work', pages: ['projects', 'goals'], people: [ORG_CHART, 'DEPARTMENT', 'TEAM', 'VENDOR', 'CLIENT'] };
const HOME: SetupPreset = { id: 'home', name: 'Home', pages: ['projects'], people: ['FAMILY', 'FRIENDS', 'SERVICE'] };

export const SETUP_PRESETS: readonly SetupPreset[] = [WORK, HOME];

export const DEFAULT_PRESET = WORK;

const setupOf = (pages: readonly PageId[], people: readonly string[]): NotebookSetup => ({ pages, people: { shown: people, hidden: [] } });

/** What a notebook gets when nothing is given. */
export const DEFAULT_SETUP: NotebookSetup = setupOf(WORK.pages, WORK.people);

/** The known pages in `ids`, once each and in nav order; anything else is dropped. */
export const orderPages = (ids: readonly unknown[]): readonly PageId[] => PAGE_IDS.filter((id) => ids.includes(id));

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : [];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

/**
 * The setup in a notebook.json. One from before it has a `profile` (`work` or `home`,
 * `work` when missing), or for a short while `sections`, and keeps what that showed.
 */
export const readSetup = (data: Readonly<Record<string, unknown>>): NotebookSetup => {
  const { pages, people, sections } = data;
  if (Array.isArray(pages) && isRecord(people)) {
    return { pages: orderPages(pages), people: { shown: strings(people['shown']), hidden: strings(people['hidden']) } };
  }
  if (Array.isArray(sections)) {
    return setupOf(orderPages(sections), [...(sections.includes('org') ? WORK.people : []), ...(sections.includes('personal') ? HOME.people : [])]);
  }
  return data['profile'] === 'home' ? setupOf(HOME.pages, HOME.people) : DEFAULT_SETUP;
};
