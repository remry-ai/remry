import { ORG_CHART } from './people-sections';
import type { PeopleModule } from './types';

/** The org chart (titles, who reports to whom) and the kinds of group a workplace has. */
export const ORG_MODULE: PeopleModule = {
  id: 'org',
  sections: [ORG_CHART],
  groupKinds: [
    { key: 'TEAM', name: 'Team', plural: 'Teams', exclusive: false, external: false },
    { key: 'DEPARTMENT', name: 'Department', plural: 'Departments', exclusive: true, external: false },
    // Outside companies: members are contacts there, kept off the org chart.
    { key: 'VENDOR', name: 'Vendor', plural: 'Vendors', exclusive: false, external: true },
    { key: 'CLIENT', name: 'Client', plural: 'Clients', exclusive: false, external: true }
  ],
  personFields: [
    { module: 'org', key: 'title', label: 'Title', input: 'text', placeholder: 'e.g. Senior Engineer' },
    { module: 'org', key: 'leadId', label: 'Lead', input: 'person' }
  ],
  personRelationKinds: [{ key: 'LEAD_OF', label: 'Lead of', inverseLabel: 'Reports to', symmetric: false, exclusive: true }]
};
