import { z } from 'zod';
import { router, procedure } from '$shared/trpc/init';
import { getReadyRegistry } from '$shared/db/bootstrap.server';
import { notebookModel } from '$shared/modules/model';
import { MODULE_IDS, type ModuleId } from '$shared/modules/types';
import { seedGroupKinds } from '$api/group-kind/operations';
import { seedPersonRelationKinds } from '$api/person-relation-kind/operations';
import { createNotebook, listNotebooks, renameNotebook, setDefaultNotebook, setNotebookSections } from './operations';

/**
 * The switchable sections. People and groups are always on, since the rest is owned by them.
 * org: titles, leads, teams and departments, vendors and clients. personal: birthdays and family.
 */
const sectionsInput = z.array(z.enum(MODULE_IDS));

/** The group and relation kinds the sections just turned on bring. */
const setUpModules = async (notebookId: string, added: readonly ModuleId[]): Promise<void> => {
  if (added.length === 0) return;
  const reg = await getReadyRegistry(notebookId);
  const model = notebookModel(added);
  await seedGroupKinds(reg, model.groupKinds);
  await seedPersonRelationKinds(reg, model.personRelationKinds);
};

export const notebookRouter = router({
  list: procedure
    .meta({ description: 'Lists the user\'s notebooks (id, name, sections) and which is the default. Call it first.' })
    .query(({ ctx }) => listNotebooks(ctx, ctx.notebook.id)),

  create: procedure
    .meta({ description: 'Creates a notebook: a separate database with its own people, projects and files. sections picks what it has on (without it: org, projects, goals, wiki, todos). Leave id out: it\'s made from the name, with -2, -3… if taken.' })
    .input(z.object({
      name: z.string().trim().min(1).max(100),
      id: z.string().max(40).optional(),
      sections: sectionsInput.optional()
    }))
    .mutation(({ ctx, input }) =>
      createNotebook({ notebooks: ctx.notebooks, now: ctx.reg.now, setUpModules }, input)),

  setSections: procedure
    .meta({ description: 'Sets which sections a notebook has on: the whole list, so include the ones to keep. Data in a section turned off stays stored, and comes back with it.' })
    .input(z.object({
      id: z.string(),
      sections: sectionsInput
    }))
    .mutation(({ ctx, input }) => setNotebookSections({ notebooks: ctx.notebooks, setUpModules }, input.id, input.sections)),

  rename: procedure
    .meta({ description: 'Renames a notebook. Its id stays the same.' })
    .input(z.object({
      id: z.string(),
      name: z.string().trim().min(1).max(100)
    }))
    .mutation(({ ctx, input }) => renameNotebook(ctx, input.id, input.name)),

  setDefault: procedure
    .meta({ description: 'Makes a notebook the default for tools called without `notebook`.' })
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => setDefaultNotebook(ctx, input.id)),
});
