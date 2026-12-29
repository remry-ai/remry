// The People page shows a table or the focus graph (the home page's), chosen by
// `?view=`. A notebook about personal life opens on the graph, centred on "me"; one with
// the org chart, or neither, on the table. Pure, so the load and the page agree.

import type { NotebookModel } from '$shared/modules/model';

export const PEOPLE_VIEWS = ['graph', 'table'] as const;

export type PeopleView = (typeof PEOPLE_VIEWS)[number];

export const defaultPeopleView = (model: Pick<NotebookModel, 'has'>): PeopleView => (model.has('personal') && !model.has('org') ? 'graph' : 'table');

export const parsePeopleView = (value: string | null, model: Pick<NotebookModel, 'has'>): PeopleView =>
  (PEOPLE_VIEWS as readonly string[]).includes(value ?? '') ? (value as PeopleView) : defaultPeopleView(model);

/** The graph's middle when none is asked for: me, else the first person. */
export const defaultPeopleFocus = (
  persons: readonly { readonly id: string; readonly isMe: boolean }[]
): string | null => (persons.find((p) => p.isMe) ?? persons[0])?.id ?? null;
