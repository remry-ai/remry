import type { ModuleDefinition } from './types';

/** The org chart: titles, who reports to whom, teams and departments, vendors and clients, the org map. */
export const ORG_MODULE: ModuleDefinition = {
  id: 'org',
  name: 'Org chart',
  hint: 'Titles and leads, teams and departments, vendors and clients, and the org map in place of People and Groups.',
  groupKinds: [
    { key: 'TEAM', name: 'Team', plural: 'Teams', exclusive: false, external: false },
    { key: 'DEPARTMENT', name: 'Department', plural: 'Departments', exclusive: true, external: false },
    // Outside companies: members are contacts there, listed under Outside on the org map.
    { key: 'VENDOR', name: 'Vendor', plural: 'Vendors', exclusive: false, external: true },
    { key: 'CLIENT', name: 'Client', plural: 'Clients', exclusive: false, external: true }
  ],
  personFields: [
    { module: 'org', key: 'title', label: 'Title', input: 'text', placeholder: 'e.g. Senior Engineer' },
    { module: 'org', key: 'leadId', label: 'Lead', input: 'person' }
  ],
  personRelationKinds: [{ key: 'LEAD_OF', label: 'Lead of', inverseLabel: 'Reports to', symmetric: false, exclusive: true }],
  entityTypes: [],
  nav: [{ href: '/app/orgmap', label: 'Org', replaces: ['/app/people', '/app/groups'], after: '/app' }],
  routes: ['/app/orgmap'],
  procedures: [],
  homeWidgets: []
};
