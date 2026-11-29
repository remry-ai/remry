import { z } from 'zod';
import { ARCHIVE_FILTERS } from '$shared/types/enums';
import { PAGE_BODY_TYPES } from '$shared/types/pages';
import { router, procedure } from '$shared/trpc/init';
import { refusingPrompt } from '$api/attached/sync/moved-prompt';
import { setArchived } from '$api/_archive';
import { addPageImage, createPage, deletePage, getPage, listPages, updatePage } from './operations';

import { imageUploadDescription, imageUploadFields } from '$api/_images';
import { refuseAppSources } from '$api/_image-source';
import { becomesDrawing, drawingGated } from '$api/_license';
import { CHECKLIST_SHAPE } from '$shared/utils/checklist';

// doc: content is markdown. sheet: content is JSON, {"columns":[{"title":"Item"},{"title":"Cost"}],"data":[["Rent","1200"],["Total","=SUM(B1:B1)"]]};
// cells are strings, and a cell starting with = is a formula the app evaluates. drawing: content is
// JSON, {"skeleton":[{"type":"rectangle","id":"a","label":{"text":"Start"}},{"type":"arrow","start":{"id":"a"},"end":{"id":"b"}},…]}
// (the skill's references/drawings.md), which the app expands into an Excalidraw scene.
const bodyType = z.enum(PAGE_BODY_TYPES);

export const pageRouter = router({
  list: procedure
    .meta({ description: 'Lists wiki pages (titles and the page tree), optionally under one parent.' })
    .input(z.object({
      parentId: z.string().nullable().optional(),
      archived: z.enum(ARCHIVE_FILTERS).default('exclude')
    }).default({}))
    .query(({ ctx, input }) => listPages(ctx.reg, input)),

  get: procedure
    .meta({ description: 'One wiki page with its content.' })
    .input(z.object({ id: z.string() }))
    .query(({ ctx, input }) => getPage(ctx.reg, input.id)),

  create: procedure
    .meta({ description: `Creates a wiki page: markdown content (link a Remry item as [Title](<its path>), a web page as [Title](https://…)), or with bodyType sheet a spreadsheet, with bodyType drawing a diagram, with bodyType checklist items to tick off. ${CHECKLIST_SHAPE}.` })
    .input(z.object({
      title: z.string().min(1).max(200),
      bodyType: bodyType.optional(),
      parentId: z.string().optional(),
      content: z.string().optional()
    }))
    .mutation(({ ctx, input }) => drawingGated(ctx, ctx.reg, input.bodyType === 'drawing', () => createPage(ctx.reg, input))),

  update: procedure
    .meta({ description: `Changes a page's title, parent or content, which replaces it whole (page.get it first). A sync page's content (it has a prompt) is written from its sources (or with sync.save, which also records the sync). For a checklist page: ${CHECKLIST_SHAPE}.` })
    .input(refusingPrompt({
      id: z.string(),
      title: z.string().min(1).max(200).optional(),
      bodyType: bodyType.optional(),
      parentId: z.string().nullable().optional(),
      content: z.string().optional()
    }))
    // A new drawing past the free ones is Remry Pro.
    .mutation(async ({ ctx, input: { id, ...data } }) =>
      drawingGated(ctx, ctx.reg, await becomesDrawing(ctx.reg, 'PAGE', id, data.bodyType), () => updatePage(ctx.reg, id, data, { fromSync: ctx.surface === 'tool' }))),

  uploadImage: procedure
    .meta({ description: imageUploadDescription('wiki page', 'page.update') })
    .input(z.object({ pageId: z.string(), ...imageUploadFields }))
    .mutation(({ ctx, input }) => {
      const surface = refuseAppSources(input, ctx.surface);
      if (!surface.ok) return surface;
      return addPageImage(ctx.reg, input.pageId, { source: input, insert: input.insert, alt: input.alt }, { fromSync: ctx.surface === 'tool' });
    }),

  archive: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => setArchived(ctx.reg, 'PAGE', input.id, true)),

  unarchive: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => setArchived(ctx.reg, 'PAGE', input.id, false)),

  delete: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => deletePage(ctx.reg, input.id))
});
