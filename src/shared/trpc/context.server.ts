// tRPC context: the notebook a call runs against, its Registry (`reg`), the
// notebook store for the `notebook` procedures, and the Pro license check. Routes forward `ctx.reg` (or a
// slice of it) into operations.
//
// Only the web app's context has `pdfConverter`, `pageChat` and `syncRunner`, which run the
// local Claude Code CLI. It isn't on the Registry, and the CLI and MCP server go without it.

import type { RequestEvent } from '@sveltejs/kit';
import { getPdfConverter } from '$shared/assist/pdf-converter.server';
import { getPageChat } from '$shared/assist/page-chat.server';
import { getSyncRunner } from '$shared/assist/sync-runner.server';
import { getReadyRegistry } from '$shared/db/bootstrap.server';
import { currentLicense } from '$shared/license/store.server';
import { getNotebookStore } from '$shared/notebooks/current.server';
import type { NotebookStore } from '$shared/notebooks/store.server';
import type { Registry } from '$shared/registry';
import type { LicenseStatus } from '$shared/types/license';
import type { NotebookInfo } from '$shared/types/notebook';
import { notebookModel, type NotebookModel } from '$shared/modules/model';
import type { PdfConverter } from '$shared/types/pdf-conversion';
import type { PageChat } from '$shared/types/page-chat';
import type { SyncRunner } from '$shared/types/sync-now';

export interface Context {
  readonly reg: Registry;
  readonly notebook: NotebookInfo;
  /** What the notebook is made of: the core, the pages it has on, and what its People sections bring. */
  readonly model: NotebookModel;
  readonly notebooks: NotebookStore;
  /**
   * Who's calling: the web app's own pages (`app`), or Claude through the CLI or MCP server
   * (`tool`). A sync doc's text is read-only in the app's editor but Claude's tools write it.
   */
  readonly surface: 'app' | 'tool';
  /** The Remry Pro license on this computer, checked when called (see src/api/_license.ts). */
  readonly license: () => Promise<LicenseStatus>;
  readonly pdfConverter?: PdfConverter;
  readonly pageChat?: PageChat;
  readonly syncRunner?: SyncRunner;
}

/** Used by the HTTP handler and by in-process callers (the CLI and MCP server). */
export const createNotebookContext = async (notebook: NotebookInfo): Promise<Context> => ({
  reg: await getReadyRegistry(notebook.id),
  notebook,
  model: notebookModel(notebook),
  notebooks: getNotebookStore(),
  surface: 'tool',
  license: () => currentLicense()
});

/** `event.locals.notebook` is set by notebookHandle in hooks.server.ts. */
export const createContext = async (opts: { readonly event: RequestEvent }): Promise<Context> => ({
  ...(await createNotebookContext(opts.event.locals.notebook)),
  surface: 'app',
  pdfConverter: getPdfConverter(),
  pageChat: getPageChat(),
  syncRunner: getSyncRunner()
});
