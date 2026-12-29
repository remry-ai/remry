// Notebooks: list, create, rename, and choose the default the CLI and MCP tools use.
// There is deliberately no delete: removing a notebook means moving its folder out
// of <data dir>/Notebooks by hand, and its snapshots stay in Backups.

import { ok, err, type Result } from '$shared/utils/result';
import { isNotebookId, NOTEBOOK_ID_RULE, uniqueNotebookId } from '$shared/notebooks/id';
import type { NotebookStore } from '$shared/notebooks/store.server';
import { DEFAULT_SECTIONS, orderSections } from '$shared/modules/sections';
import type { ModuleId } from '$shared/modules/types';
import type { NotebookInfo, NotebookSummary } from '$shared/types/notebook';

export interface NotebookDeps {
  readonly notebooks: NotebookStore;
  readonly now: () => Date;
  /** Gives a notebook what the modules just turned on start with (group and person relation kinds). */
  readonly setUpModules?: (notebookId: string, added: readonly ModuleId[]) => Promise<void>;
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

export const createNotebook = async (
  deps: NotebookDeps,
  input: { readonly name: string; readonly id?: string; readonly sections?: readonly ModuleId[] }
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

  const notebook: NotebookInfo = { id, name, sections: orderSections(input.sections ?? DEFAULT_SECTIONS), createdAt: deps.now().toISOString() };
  await deps.notebooks.create(notebook);
  await deps.setUpModules?.(notebook.id, notebook.sections);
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

/**
 * Replaces the notebook's sections. A section turned on brings its starting group and
 * relation kinds; one that was already on doesn't, so kinds the user deleted stay deleted.
 * Data in a section turned off stays stored.
 */
export const setNotebookSections = async (
  deps: Pick<NotebookDeps, 'notebooks' | 'setUpModules'>,
  id: string,
  sections: readonly ModuleId[]
): Promise<Result<NotebookInfo>> => {
  const existing = await deps.notebooks.list();
  const notebook = existing.find((n) => n.id === id);
  if (!notebook) return err(notFound(id, existing));
  const next = orderSections(sections);
  await deps.notebooks.setSections(id, next);
  await deps.setUpModules?.(id, next.filter((s) => !notebook.sections.includes(s)));
  return ok({ ...notebook, sections: next });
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
