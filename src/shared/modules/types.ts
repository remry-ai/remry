// What differs between notebooks. Two pages can be turned off (projects, goals), and
// the People page shows the sections a notebook picks: the org chart and group kinds.
// Some sections bring more than groups: a people module adds person fields (a title
// and lead; a birthday) and relation kinds. Client-safe; the server parts (person
// extensions) are in $api/modules.

import type { EntityType } from '$shared/types/enums';

/** Pages a notebook can turn off, in nav order. Everything else is always on. */
export const PAGE_IDS = ['projects', 'goals'] as const;

export type PageId = (typeof PAGE_IDS)[number];

export type PeopleModuleId = 'org' | 'personal';

export type ModuleId = PageId | PeopleModuleId;

/** A predefined group kind, added to a notebook when its section is shown on People. */
export interface GroupKindSeed {
  readonly key: string;
  readonly name: string;
  readonly plural: string;
  readonly exclusive: boolean;
  /** Its groups are outside companies (a vendor, a client); members are contacts there. */
  readonly external: boolean;
}

/** A person relation kind a module brings ("Lead of" / "Reports to"), added to a notebook when one of the module's sections is shown. */
export interface PersonRelationKindSeed {
  readonly key: string;
  readonly label: string;
  readonly inverseLabel: string;
  readonly symmetric: boolean;
  /** The `to` person has one at most: adding another replaces it. */
  readonly exclusive: boolean;
}

/** A field a module adds to people, kept in the module's own table. */
export interface PersonFieldDescriptor {
  readonly module: PeopleModuleId;
  readonly key: string;
  readonly label: string;
  readonly input: 'text' | 'person' | 'birthday';
  readonly placeholder?: string;
}

export interface NavItem {
  readonly href: string;
  readonly label: string;
  /** Other routes it stands for (People also covers the group pages). */
  readonly covers?: readonly string[];
}

/** A page a notebook can turn off, with the entity type and procedures that go with it. */
export interface PageDefinition {
  readonly id: PageId;
  readonly name: string;
  readonly hint: string;
  readonly entityType: EntityType;
  /** Its app route; everything under it goes too. */
  readonly route: string;
  /** Its procedures' prefix (`goal.`). */
  readonly procedures: string;
}

export interface PeopleModule {
  readonly id: PeopleModuleId;
  /** The People sections that turn it on, any one of them. */
  readonly sections: readonly string[];
  readonly groupKinds: readonly GroupKindSeed[];
  readonly personFields: readonly PersonFieldDescriptor[];
  readonly personRelationKinds: readonly PersonRelationKindSeed[];
}
