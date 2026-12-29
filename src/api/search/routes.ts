import { z } from 'zod';
import { router, procedure } from '$shared/trpc/init';
import { ENTITY_TYPES, RELATABLE_TYPES } from '$shared/types/enums';
import { SEARCH_TYPES, type SearchType } from '$shared/types/search';
import { notInModelMessage, type NotebookModel } from '$shared/modules/model';
import { err } from '$shared/utils/result';
import { searchNotebook, SEARCH_LIMITS } from './operations';
import { recallEntity, RECALL_LIMITS } from './recall';

/** Leaves out what a section that's off holds: a hit there would open a page the notebook doesn't show. */
const shownTypes = (model: NotebookModel, asked: readonly SearchType[] = []): SearchType[] =>
  (asked.length > 0 ? asked : SEARCH_TYPES).filter((type) => model.shows(type === 'GOAL_CHECKIN' ? 'GOAL' : type));

// Full-text search and recall are Remry Pro (src/api/_license.ts).
export const searchRouter = router({
  query: procedure
    .meta({ description: 'Full-text search over names, notes, docs, pages, todos, comments, links and check-ins. Supports quoted phrases and -exclusions. Remry Pro.' })
    .input(z.object({
      q: z.string().min(1).max(SEARCH_LIMITS.query)
        .describe('Words to find (all must match; each also matches as a prefix). "exact phrase", a OR b, -exclude'),
      types: z.array(z.enum(SEARCH_TYPES)).optional(),
      within: z.object({ entityType: z.enum(ENTITY_TYPES), entityId: z.string().min(1) }).optional()
        .describe('Only this entity and what is attached to it (its notes, docs, todos, comments, links)'),
      includeArchived: z.boolean().optional().describe('Also search archived entities and what is attached to them'),
      limit: z.number().int().min(1).max(SEARCH_LIMITS.results).optional()
    }))
    .query(({ ctx, input }) => {
      const types = shownTypes(ctx.model, input.types);
      const owner = types.length === 0 && input.types?.[0] ? ctx.model.typeOwner(input.types[0] === 'GOAL_CHECKIN' ? 'GOAL' : input.types[0]) : null;
      if (owner) return err(new Error(notInModelMessage(ctx.model, owner, `Searching ${input.types?.join(', ')}`)));
      return searchNotebook(ctx.reg, { ...input, types });
    }),

  recall: procedure
    .meta({ description: 'Everything about one entity: its notes, todos, docs, links, tags, relations, owned goals and projects, and text elsewhere that names it.' })
    .input(z.object({
      entityType: z.enum(RELATABLE_TYPES),
      entityId: z.string().min(1),
      limit: z.number().int().min(1).max(RECALL_LIMITS.maxItems).optional()
    }))
    .query(({ ctx, input }) => {
      const owner = ctx.model.typeOwner(input.entityType);
      if (owner) return err(new Error(notInModelMessage(ctx.model, owner, input.entityType)));
      return recallEntity(ctx.reg, input.entityType, input.entityId, input.limit);
    })
});
