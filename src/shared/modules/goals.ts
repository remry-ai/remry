import type { ModuleDefinition } from './types';

/** Goals with targets, periods and check-ins. */
export const GOALS_MODULE: ModuleDefinition = {
  id: 'goals',
  name: 'Goals',
  hint: 'Targets, periods and check-ins.',
  groupKinds: [],
  personFields: [],
  personRelationKinds: [],
  entityTypes: ['GOAL'],
  nav: [{ href: '/app/goals', label: 'Goals' }],
  routes: ['/app/goals'],
  procedures: ['goal.'],
  homeWidgets: []
};
