// The open notebook's model (the core, the pages it has on, and what its People sections bring), from the app
// layout's data. Components ask it what the notebook has: `$model.has('goals')`,
// `$model.personFields`, `$model.nav`.

import { derived, type Readable } from 'svelte/store';
import { page } from '$app/stores';
import { DEFAULT_SETUP } from '$shared/modules/setup';
import { notebookModel, type NotebookModel } from '$shared/modules/model';
import type { NotebookInfo } from '$shared/types/notebook';

export const model: Readable<NotebookModel> = derived(page, ($page) =>
  notebookModel(($page.data as { notebook?: NotebookInfo }).notebook ?? DEFAULT_SETUP)
);
