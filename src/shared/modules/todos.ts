import type { ModuleDefinition } from './types';

/** Todos, wherever they are attached. */
export const TODOS_MODULE: ModuleDefinition = {
  id: 'todos',
  name: 'Todos',
  hint: 'Todos on their own page, on Home and on everything they belong to.',
  groupKinds: [],
  personFields: [],
  personRelationKinds: [],
  entityTypes: ['TODO'],
  nav: [{ href: '/app/todos', label: 'Todos' }],
  routes: ['/app/todos'],
  procedures: ['todo.', 'home.todos'],
  homeWidgets: []
};
