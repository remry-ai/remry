import { z } from 'zod';
import { ENTITY_TYPES } from '$shared/types/enums';
import { router, procedure } from '$shared/trpc/init';
import { listLinks, findLinks, addLink, markLinkSynced, readLinkFile, removeLink, updateLink, uploadLinkFile } from './operations';
import { convertFileLink, getFileLinkConversion, transcribeFileLink } from './convert';
import { FILE_LINK_HOLDERS } from '$shared/utils/file-links';
import { recordClaudeSync } from '$api/_last-sync';
import { gated } from '$api/_license';

// Base64 inflates by a third; this stays under the 25M BODY_SIZE_LIMIT (~18 MB of file), as for a doc's PDF.
const MAX_FILE_BASE64_CHARS = 24_000_000;
/** A file link's saved text: a long PDF's worth. */
const MAX_SAVED_TEXT_CHARS = 2_000_000;

const entityTypeEnum = z.enum(ENTITY_TYPES);

export const linkRouter = router({
  list: procedure
    .meta({ description: 'An entity\'s links to outside sources.' })
    .input(z.object({ entityType: entityTypeEnum, entityId: z.string() }))
    .query(({ ctx, input }) => listLinks(ctx.reg, input.entityType, input.entityId)),

  find: procedure
    .meta({ description: 'Finds the entity linked to a URL (or to URLs containing text). Call before importing from another tool (Linear, Notion, Jira), and update the entity it finds instead of duplicating it; attach a link to the source (link.add, synced: true) on anything you create.' })
    .input(z.object({
      url: z.string().min(1).max(2000).optional(),
      contains: z.string().min(1).max(200).optional()
    }))
    .query(({ ctx, input }) => findLinks(ctx.reg, input)),

  add: procedure
    .meta({ description: "Attaches a URL to an entity. synced: true marks it as imported from that source now, with sourceEditedAt the source's own last-edited time. syncSource: true makes it one of the entity's sync sources (a person, group, project, goal or wiki page; see sync.setPrompt)." })
    .input(z.object({
      entityType: entityTypeEnum,
      entityId: z.string(),
      url: z.string().url().max(2000),
      title: z.string().max(200).optional(),
      synced: z.boolean().optional(),
      sourceEditedAt: z.coerce.date().optional(),
      syncSource: z.boolean().optional()
    }))
    .mutation(async ({ ctx, input }) => {
      const added = await addLink(ctx.reg, input.entityType, input.entityId, input);
      // Called by Claude (the app's own sync marks sources through the operation), so it's Claude's sync.
      if (added.ok && input.synced) await recordClaudeSync(ctx.reg, added.value.id);
      return added;
    }),

  read: procedure
    .meta({ description: "Reads a file uploaded as a link (a url starting storage://): its saved text when it has one, else the file (a text file's text, or an image or PDF to look at). original: true opens the file itself: use it only when the question needs what text can't hold (a chart, the layout, handwriting, a [Figure: …] line) or the user points you at the file. After reading a PDF or image with textSaved false, save its text with link.update so later reads skip the file. Not for an outside link: read that with its own tool." })
    .input(z.object({ id: z.string(), original: z.boolean().optional() }))
    .query(({ ctx, input }) => readLinkFile(ctx.reg, input.id, { original: input.original })),

  update: procedure
    .meta({ description: "Renames a link, saves a file link's text (what you read in its PDF or image) so later reads return that instead of the file (text: null clears it), or makes it one of its entity's sync sources (syncSource)." })
    .input(z.object({
      id: z.string(),
      title: z.string().max(200).nullable().optional(),
      text: z.string().max(MAX_SAVED_TEXT_CHARS).nullable().optional(),
      syncSource: z.boolean().optional()
    }))
    .mutation(({ ctx, input }) => updateLink(ctx.reg, input.id, input)),

  upload: procedure
    .meta({ description: "Uploads a file as a link on a person, group, project, goal, wiki page or doc: stored in its folder, the link points at it (storage://…) and is titled with fileName. Any file you can read (a PDF, an image, Markdown, CSV…). Send one of text (a text file's contents, as they are) or dataBase64 (the file's bytes as base64; a data: URL is fine)." })
    .input(z.object({
      entityType: z.enum(FILE_LINK_HOLDERS),
      entityId: z.string(),
      fileName: z.string().max(255).optional(),
      text: z.string().max(MAX_FILE_BASE64_CHARS).optional(),
      dataBase64: z.string().max(MAX_FILE_BASE64_CHARS).optional(),
      syncSource: z.boolean().optional()
    }).refine((input) => (input.text === undefined) !== (input.dataBase64 === undefined), {
      message: 'Send one of text (a text file\'s contents) or dataBase64 (any file\'s bytes as base64), not both.',
      path: ['dataBase64']
    }))
    .mutation(({ ctx, input }) => uploadLinkFile(
      ctx.reg, input.entityType, input.entityId,
      input.text !== undefined ? { text: input.text } : { dataBase64: input.dataBase64 ?? '' },
      input.fileName,
      { syncSource: input.syncSource }
    )),

  convert: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => gated(ctx, 'ai', () => convertFileLink(ctx.reg, ctx.pdfConverter, ctx.notebook.id, input.id))),

  // The web app's "Re-read": saves a file link's text with the local Claude (link.conversion with LINK and its id until done).
  transcribe: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => transcribeFileLink(ctx.reg, ctx.pdfConverter, ctx.notebook.id, input.id)),

  conversion: procedure
    .input(z.object({ entityType: z.enum(['DOC', 'PAGE', 'LINK']), entityId: z.string() }))
    .query(({ ctx, input }) => getFileLinkConversion(ctx.pdfConverter, ctx.notebook.id, input.entityType, input.entityId)),

  markSynced: procedure
    .meta({ description: "Records that an entity was updated from its linked source now, or checked and found current. Pass sourceEditedAt, the source's own last-edited time, so the next check compares that instead of reading the source. Before re-reading a source, compare its own last-edited time with the link's sourceEditedAt: when it's no later, nothing changed, so call this with that time and skip reading it." })
    .input(z.object({ id: z.string(), sourceEditedAt: z.coerce.date().optional() }))
    .mutation(async ({ ctx, input }) => {
      const marked = await markLinkSynced(ctx.reg, input.id, input.sourceEditedAt);
      if (marked.ok) await recordClaudeSync(ctx.reg, marked.value.id);
      return marked;
    }),

  remove: procedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => removeLink(ctx.reg, input.id)),
});
