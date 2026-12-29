// Route guard for pages a notebook can turn off (/app/projects, /app/goals): one with
// that page off goes home instead.

import { redirect } from '@sveltejs/kit';
import { notebookModel } from '$shared/modules/model';
import type { NotebookInfo } from '$shared/types/notebook';

export const requireRoute = (notebook: NotebookInfo, pathname: string): void => {
  if (notebookModel(notebook).routeOwner(pathname)) redirect(307, '/app');
};
