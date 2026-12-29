import type { ModuleDefinition } from './types';

/** Wiki pages. */
export const WIKI_MODULE: ModuleDefinition = {
  id: 'wiki',
  name: 'Wiki',
  hint: 'Pages of text, spreadsheets, checklists and drawings.',
  groupKinds: [],
  personFields: [],
  personRelationKinds: [],
  entityTypes: ['PAGE'],
  nav: [{ href: '/app/wiki', label: 'Wiki' }],
  routes: ['/app/wiki'],
  procedures: ['page.'],
  homeWidgets: []
};
