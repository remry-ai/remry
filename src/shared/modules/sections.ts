// A notebook's sections: the modules it has on, in MODULE_IDS order. Presets fill in
// the New notebook form and are never stored; a notebook only knows its sections.

import { MODULE_IDS, type ModuleId } from './types';

export interface SectionPreset {
  readonly id: string;
  readonly name: string;
  readonly sections: readonly ModuleId[];
}

const WORK: SectionPreset = { id: 'work', name: 'Work', sections: ['org', 'projects', 'goals', 'wiki', 'todos'] };
const HOME: SectionPreset = { id: 'home', name: 'Home', sections: ['projects', 'wiki', 'todos', 'personal'] };

export const SECTION_PRESETS: readonly SectionPreset[] = [WORK, HOME];

/** What a notebook gets when its sections aren't given. */
export const DEFAULT_SECTIONS: readonly ModuleId[] = WORK.sections;

/** The known sections in `ids`, once each and in order; anything else is dropped. */
export const orderSections = (ids: readonly unknown[]): readonly ModuleId[] => MODULE_IDS.filter((id) => ids.includes(id));

/**
 * The sections in a notebook.json. One written before sections has a `profile`
 * (`work` or `home`, `work` when missing) and keeps what that profile showed.
 */
export const readSections = (data: Readonly<Record<string, unknown>>): readonly ModuleId[] => {
  const sections = data['sections'];
  if (Array.isArray(sections)) return orderSections(sections);
  return data['profile'] === 'home' ? HOME.sections : DEFAULT_SECTIONS;
};
