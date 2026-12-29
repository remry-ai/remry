import type { ModuleDefinition } from './types';

/** Projects, their sub-projects and dependencies. */
export const PROJECTS_MODULE: ModuleDefinition = {
  id: 'projects',
  name: 'Projects',
  hint: 'Projects and sub-projects, with owners, dates and dependencies.',
  groupKinds: [],
  personFields: [],
  personRelationKinds: [],
  entityTypes: ['PROJECT'],
  nav: [{ href: '/app/projects', label: 'Projects' }],
  routes: ['/app/projects'],
  procedures: ['project.'],
  homeWidgets: []
};
