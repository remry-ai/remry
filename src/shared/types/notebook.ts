// A notebook is a separate local database and files folder: work, or a personal project.

import type { ModuleId } from '$shared/modules/types';

export interface NotebookInfo {
  /** Folder name, `--notebook` value and `?notebook=` value. Never changes. */
  readonly id: string;
  readonly name: string;
  /** The sections it has on (`$shared/modules`), in nav order. */
  readonly sections: readonly ModuleId[];
  /** ISO timestamp. */
  readonly createdAt: string;
}

export interface NotebookSummary extends NotebookInfo {
  /** The notebook this call ran against. */
  readonly isCurrent: boolean;
  /** The notebook the CLI and MCP tools use when none is named. */
  readonly isDefault: boolean;
}
