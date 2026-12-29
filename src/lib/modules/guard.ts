// Route guard for pages a section owns (/app/goals, /app/wiki): a notebook with
// that section off goes home instead.

import { redirect } from '@sveltejs/kit';
import { notebookModel } from '$shared/modules/model';
import type { NotebookInfo } from '$shared/types/notebook';

export const requireRoute = (notebook: NotebookInfo, pathname: string): void => {
  if (notebookModel(notebook.sections).routeOwner(pathname)) redirect(307, '/app');
};
