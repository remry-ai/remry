import type { PageDefinition, PageId } from './types';

export const PAGES: Readonly<Record<PageId, PageDefinition>> = {
  projects: {
    id: 'projects',
    name: 'Projects',
    hint: 'Projects and sub-projects, with owners, dates and dependencies.',
    entityType: 'PROJECT',
    route: '/app/projects',
    procedures: 'project.'
  },
  goals: {
    id: 'goals',
    name: 'Goals',
    hint: 'Targets, periods and check-ins.',
    entityType: 'GOAL',
    route: '/app/goals',
    procedures: 'goal.'
  }
};
