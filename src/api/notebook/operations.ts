// Notebooks: list, create, rename, and choose the default the CLI and MCP tools use.
// There is deliberately no delete: removing a notebook means moving its folder out
// of <data dir>/Notebooks by hand, and its snapshots stay in Backups.

import { ok, err, type Result } from '$shared/utils/result';
import { isNotebookId, NOTEBOOK_ID_RULE, uniqueNotebookId } from '$shared/notebooks/id';
import type { NotebookStore } from '$shared/notebooks/store.server';
import { PREDEFINED_KINDS } from '$shared/modules/model';
import { ORG_CHART } from '$shared/modules/people-sections';
import { DEFAULT_SETUP, orderPages } from '$shared/modules/setup';
import type { PageId } from '$shared/modules/types';
import type { NotebookInfo, NotebookSummary } from '$shared/types/notebook';

export interface NotebookDeps {
  readonly notebooks: NotebookStore;
  readonly now: () => Date;
  /** Gives a notebook the group and relation kinds People sections need. */
  readonly seedSections?: (notebookId: string, keys: readonly string[]) => Promise<void>;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const notFound = (id: string, notebooks: readonly NotebookInfo[]): Error =>
  new Error(`There is no notebook "${id}". Notebooks: ${notebooks.map((n) => n.id).join(', ') || 'none'}.`);

export const listNotebooks = async (
  deps: Pick<NotebookDeps, 'notebooks'>,
  currentId: string
): Promise<Result<readonly NotebookSummary[]>> => {
  const [notebooks, defaultId] = await Promise.all([deps.notebooks.list(), deps.notebooks.getDefault()]);
  return ok(notebooks.map((n) => ({ ...n, isCurrent: n.id === currentId, isDefault: n.id === defaultId })));
};

/** An error for a section key that's neither the org chart, a kind the notebook has, nor a predefined one. */
const unknownSection = (keys: readonly string[], kinds: readonly string[]): Error | null => {
  const known = [...new Set([ORG_CHART, ...kinds, ...PREDEFINED_KINDS.map((k) => k.key)])];
  const bad = keys.find((key) => !known.includes(key));
  return bad === undefined ? null : new Error(`There is no People section "${bad}". Sections: ${known.join(', ')}. Add another kind with groupKind.create.`);
};

export const createNotebook = async (
  deps: NotebookDeps,
  input: { readonly name: string; readonly id?: string; readonly pages?: readonly PageId[]; readonly people?: readonly string[] }
): Promise<Result<NotebookInfo>> => {
  const name = input.name.trim();
  if (!name) return err(new Error('Give the notebook a name'));

  const existing = await deps.notebooks.list();
  const named = existing.find((n) => sameName(n.name, name));
  if (named) return err(new Error(`There is already a notebook named "${named.name}" (id ${named.id}).`));

  // An id given (the CLI's --id) is checked as given; without one, it's made from the name and
  // never clashes (the app doesn't ask for one).
  const given = input.id?.trim();
  if (given && !isNotebookId(given)) return err(new Error(`"${given}" can't be a notebook id. Use ${NOTEBOOK_ID_RULE}.`));
  const sameId = given ? existing.find((n) => n.id === given) : undefined;
  if (sameId) return err(new Error(`There is already a notebook with id "${given}" (${sameId.name}). Pass a different id, or leave it out.`));
  const id = given || uniqueNotebookId(name, new Set(existing.map((n) => n.id)));

  const people = [...new Set(input.people ?? DEFAULT_SETUP.people.shown)];
  const unknown = unknownSection(people, []);
  if (unknown) return err(unknown);
  const notebook: NotebookInfo = {
    id,
    name,
    pages: orderPages(input.pages ?? DEFAULT_SETUP.pages),
    people: { shown: people, hidden: [] },
    createdAt: deps.now().toISOString()
  };
  await deps.notebooks.create(notebook);
  await deps.seedSections?.(notebook.id, people);
  return ok(notebook);
};

export const renameNotebook = async (
  deps: Pick<NotebookDeps, 'notebooks'>,
  id: string,
  name: string
): Promise<Result<NotebookInfo>> => {
  const trimmed = name.trim();
  if (!trimmed) return err(new Error('Give the notebook a name'));
  const existing = await deps.notebooks.list();
  const notebook = existing.find((n) => n.id === id);
  if (!notebook) return err(notFound(id, existing));
  const named = existing.find((n) => n.id !== id && sameName(n.name, trimmed));
  if (named) return err(new Error(`There is already a notebook named "${named.name}" (id ${named.id}).`));

  await deps.notebooks.rename(id, trimmed);
  return ok({ ...notebook, name: trimmed });
};

/** Which pages the notebook has on, of the ones that can be off. What's on a page turned off stays stored. */
export const setNotebookPages = async (
  deps: Pick<NotebookDeps, 'notebooks'>,
  id: string,
  pages: readonly PageId[]
): Promise<Result<NotebookInfo>> => {
  const existing = await deps.notebooks.list();
  const notebook = existing.find((n) => n.id === id);
  if (!notebook) return err(notFound(id, existing));
  const next = orderPages(pages);
  await deps.notebooks.setSetup(id, { pages: next });
  return ok({ ...notebook, pages: next });
};

/**
 * Which sections the People page shows, in order; every other kind is hidden, and nothing
 * is deleted. Showing a predefined kind the notebook doesn't have adds it.
 */
export const setPeopleSections = async (
  deps: Pick<NotebookDeps, 'notebooks' | 'seedSections'> & { readonly kindsOf: (notebookId: string) => Promise<readonly string[]> },
  id: string,
  shown: readonly string[]
): Promise<Result<NotebookInfo>> => {
  const existing = await deps.notebooks.list();
  const notebook = existing.find((n) => n.id === id);
  if (!notebook) return err(notFound(id, existing));
  const kinds = await deps.kindsOf(id);
  const unknown = unknownSection(shown, kinds);
  if (unknown) return err(unknown);
  const people = { shown: [...new Set(shown)], hidden: kinds.filter((k) => !shown.includes(k)) };
  // Only what's new to the page: a relation kind the user deleted doesn't come back with a reorder.
  await deps.seedSections?.(id, people.shown.filter((key) => !notebook.people.shown.includes(key) || (key !== ORG_CHART && !kinds.includes(key))));
  await deps.notebooks.setSetup(id, { people });
  return ok({ ...notebook, people });
};

export const setDefaultNotebook = async (
  deps: Pick<NotebookDeps, 'notebooks'>,
  id: string
): Promise<Result<NotebookInfo>> => {
  const existing = await deps.notebooks.list();
  const notebook = existing.find((n) => n.id === id);
  if (!notebook) return err(notFound(id, existing));
  await deps.notebooks.setDefault(id);
  return ok(notebook);
};
