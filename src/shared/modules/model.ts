// What a notebook is made of: the core, the pages it has on, and what its People
// sections bring. Pure and client-safe; the app layout, the tRPC context and route
// guards all read it.

import { ENTITY_TYPES, type EntityType } from '$shared/types/enums';
import { ENTITY_DESCRIPTORS, type EntityDescriptor } from '$shared/entities/descriptors';
import { ORG_MODULE } from './org';
import { PAGES } from './pages';
import { PERSONAL_MODULE } from './personal';
import { orderPages, type NotebookSetup } from './setup';
import type { GroupKindSeed, ModuleId, NavItem, PageDefinition, PageId, PeopleModule, PersonFieldDescriptor, PersonRelationKindSeed } from './types';

export const PEOPLE_MODULES: readonly PeopleModule[] = [ORG_MODULE, PERSONAL_MODULE];

/** Every group kind a People section can bring, whether or not the notebook has it. */
export const PREDEFINED_KINDS: readonly GroupKindSeed[] = PEOPLE_MODULES.flatMap((m) => m.groupKinds);

export const PERSON_FIELDS: readonly PersonFieldDescriptor[] = PEOPLE_MODULES.flatMap((m) => m.personFields);

const modulesFor = (shown: readonly string[]): readonly PeopleModule[] =>
  PEOPLE_MODULES.filter((m) => m.sections.some((s) => shown.includes(s)));

/** What a notebook needs for People sections it starts to show: their group kinds and relation kinds. */
export const seedsForSections = (
  keys: readonly string[]
): { readonly groupKinds: readonly GroupKindSeed[]; readonly personRelationKinds: readonly PersonRelationKindSeed[] } => ({
  groupKinds: keys.flatMap((key) => PREDEFINED_KINDS.find((k) => k.key === key) ?? []),
  personRelationKinds: modulesFor(keys).flatMap((m) => m.personRelationKinds)
});

export interface NotebookModel {
  readonly pages: readonly PageId[];
  /** A page that's on, or a people module one of the shown sections turns on. */
  readonly has: (module: ModuleId) => boolean;
  /** Entity types this notebook shows. */
  readonly entityTypes: readonly EntityType[];
  readonly shows: (type: EntityType) => boolean;
  readonly entity: (type: EntityType) => EntityDescriptor;
  readonly nav: readonly NavItem[];
  /** Fields the shown People sections add to a person; `fieldsFor` ($lib/person/fields) adds any with a value. */
  readonly personFields: readonly PersonFieldDescriptor[];
  /** The page an entity type belongs to when that page is off, or null when it's shown. */
  readonly typeOwner: (type: EntityType) => PageId | null;
  /** The page an app route belongs to when that page is off, or null when it's open. */
  readonly routeOwner: (pathname: string) => PageId | null;
  /** The page a procedure belongs to when that page is off, or null when it's open. */
  readonly procedureOwner: (path: string) => PageId | null;
}

export const notebookModel = (setup: NotebookSetup): NotebookModel => {
  const pages = orderPages(setup.pages);
  const people = modulesFor(setup.people.shown);
  const off = Object.values(PAGES).filter((p) => !pages.includes(p.id));
  const owner = (match: (p: PageDefinition) => boolean): PageId | null => off.find(match)?.id ?? null;
  const typeOwner = (type: EntityType): PageId | null => owner((p) => p.entityType === type);
  const entityTypes = ENTITY_TYPES.filter((type) => !typeOwner(type));

  return {
    pages,
    has: (id) => pages.some((p) => p === id) || people.some((m) => m.id === id),
    entityTypes,
    shows: (type) => entityTypes.includes(type),
    entity: (type) => ENTITY_DESCRIPTORS[type],
    nav: [
      { href: '/app', label: 'Home' },
      { href: '/app/people', label: 'People', covers: ['/app/groups'] },
      ...pages.map((id) => ({ href: PAGES[id].route, label: PAGES[id].name })),
      { href: '/app/wiki', label: 'Wiki' },
      { href: '/app/todos', label: 'Todos' }
    ],
    personFields: people.flatMap((m) => m.personFields),
    typeOwner,
    routeOwner: (pathname) => owner((p) => pathname === p.route || pathname.startsWith(`${p.route}/`)),
    procedureOwner: (path) => owner((p) => path.startsWith(p.procedures))
  };
};

/** The actionable message for something on a page the notebook has off. */
export const notInModelMessage = (model: NotebookModel, page: PageId, what: string): string =>
  `${what} belongs to ${PAGES[page].name}, which is off in this notebook. ` +
  `If the user wants it on, call notebook.setPages with pages ${JSON.stringify(orderPages([...model.pages, page]))}.`;
