// Database bootstrap: put the data directory in the notebook layout, create the
// notebook's folder, apply pending migrations and configure SQLite for concurrent
// use. Runs at server start (hooks `init`), for each notebook a request, CLI call or
// backup first touches, and in integration test setup.

import { mkdirSync } from 'node:fs';
import { settings } from '$shared/settings/server/index.server';
import { databaseUrl, migrationsDir, notebookDir } from '$shared/settings/server/paths';
import { getNotebookStore } from '$shared/notebooks/current.server';
import { ensureLayout } from '$shared/notebooks/layout.server';
import { getRegistry } from '$shared/registry.server';
import type { Registry } from '$shared/registry';
import { applyMigrations } from './migrate.server';
import { createWaitingClient, enableWal } from './libsql.server';
import { seedSections } from '$api/notebook/seed-sections';
import { adoptStrayFileLinks } from '$api/attached/link/stray-files';

/** The first migration's name: applying it means the database is new. */
const INIT = /_init$/;

/** Apply migrations and enable WAL. Not memoised: use after replacing the database file. */
export const migrateDatabase = async (notebookId: string): Promise<{ readonly isNew: boolean }> => {
  mkdirSync(notebookDir(settings, notebookId), { recursive: true });
  const client = await createWaitingClient({ url: databaseUrl(settings, notebookId) });
  try {
    await enableWal(client);
    const result = await applyMigrations(client, migrationsDir(), getRegistry(notebookId).logger);
    if (!result.ok) throw new Error(`Database migration failed for notebook ${notebookId}: ${result.error.message}`);
    return { isNew: result.value.applied.some((name) => INIT.test(name)) };
  } finally {
    client.close();
  }
};

/** A new notebook starts with the kinds its People sections show. Only then, so kinds the user deletes stay deleted. */
const seedNew = async (notebookId: string): Promise<void> => {
  const notebook = (await getNotebookStore().list()).find((n) => n.id === notebookId);
  if (notebook) await seedSections(getRegistry(notebookId), notebook.people.shown);
};

const ready = new Map<string, Promise<void>>();

/** Idempotent per notebook, per process. Startup infrastructure: throws if the database can't be prepared. */
export const ensureDatabase = (notebookId: string): Promise<void> => {
  const existing = ready.get(notebookId);
  if (existing) return existing;
  const preparing = ensureLayout()
    .then(() => migrateDatabase(notebookId))
    .then(async ({ isNew }) => { if (isNew) await seedNew(notebookId); })
    // Files whose link a migration moved to another entity (sync_doc_per_entity) go to that entity's folder.
    .then(async () => { await adoptStrayFileLinks(getRegistry(notebookId)); });
  ready.set(notebookId, preparing);
  preparing.catch(() => ready.delete(notebookId));
  return preparing;
};

/** The notebook's Registry, once its database is ready. */
export const getReadyRegistry = async (notebookId: string): Promise<Registry> => {
  await ensureDatabase(notebookId);
  return getRegistry(notebookId);
};
