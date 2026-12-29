import { z } from 'zod';
import { router, procedure } from '$shared/trpc/init';
import { getReadyRegistry } from '$shared/db/bootstrap.server';
import { PAGE_IDS } from '$shared/modules/types';
import { listGroupKinds } from '$api/group-kind/operations';
import { seedSections } from './seed-sections';
import { createNotebook, listNotebooks, renameNotebook, setDefaultNotebook, setNotebookPages, setPeopleSections } from './operations';

const pagesInput = z.array(z.enum(PAGE_IDS));
/** ORG_CHART and group kind keys (TEAM, FAMILY), in the order to show them. */
const peopleInput = z.array(z.string().max(40)).max(100);

const seedNotebook = async (notebookId: string, keys: readonly string[]): Promise<void> => seedSections(await getReadyRegistry(notebookId), keys);

const kindsOf = async (notebookId: string): Promise<readonly string[]> => {
  const kinds = await listGroupKinds(await getReadyRegistry(notebookId));
  return kinds.ok ? kinds.value.map((k) => k.key) : [];
};

export const notebookRouter = router({
  list: procedure
    .meta({ description: 'Lists the user\'s notebooks (id, name, the pages it has on, its People sections) and which is the default. Call it first.' })
    .query(({ ctx }) => listNotebooks(ctx, ctx.notebook.id)),

  create: procedure
    .meta({ description: 'Creates a notebook: a separate database with its own people, projects and files. pages: which of projects and goals it has (both without it). people: the sections of its People page, in order: ORG_CHART and group kinds TEAM, DEPARTMENT, VENDOR, CLIENT, FAMILY, FRIENDS, SERVICE (without it, the org chart and the first four). Leave id out: it\'s made from the name, with -2, -3… if taken.' })
    .input(z.object({
      name: z.string().trim().min(1).max(100),
      id: z.string().max(40).optional(),
      pages: pagesInput.optional(),
      people: peopleInput.optional()
    }))
    .mutation(({ ctx, input }) =>
      createNotebook({ notebooks: ctx.notebooks, now: ctx.reg.now, seedSections: seedNotebook }, input)),

  setPages: procedure
    .meta({ description: 'Sets which of projects and goals a notebook has: the whole list. What was on a page turned off stays stored, and comes back with it.' })
    .input(z.object({
      id: z.string(),
      pages: pagesInput
    }))
    .mutation(({ ctx, input }) => setNotebookPages(ctx, input.id, input.pages)),

  setPeopleSections: procedure
    .meta({ description: 'Sets the sections of the People page, in order: ORG_CHART and group kind keys. Kinds left out are hidden there, not deleted. A predefined kind the notebook lacks (TEAM, DEPARTMENT, VENDOR, CLIENT, FAMILY, FRIENDS, SERVICE) is added.' })
    .input(z.object({
      id: z.string(),
      shown: peopleInput
    }))
    .mutation(({ ctx, input }) => setPeopleSections({ notebooks: ctx.notebooks, seedSections: seedNotebook, kindsOf }, input.id, input.shown)),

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
