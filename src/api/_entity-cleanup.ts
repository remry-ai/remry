// Cross-domain helper (not a domain): everything that points at an entity
// about to be deleted, and at what's attached to it, at any depth. Attached rows,
// relations and owners have no foreign key, so without this they'd be left behind.
// Run `ops` in the same $transaction as the delete, then remove its `folders` (the files
// the entity and its docs keep: images, file links) once it commits.

import type { Registry } from '$shared/registry';
import type { EntityType } from '$shared/types/enums';
import { purgeTrash, trashImages } from '$api/_images';
import { entityFileFolder } from '$shared/utils/file-links';

type BatchWrite = ReturnType<Registry['prisma']['doc']['deleteMany']>;

export interface EntityCleanup {
  readonly ops: readonly BatchWrite[];
  /** Folders to remove once the transaction commits: the entity's own and each deleted doc's (pasted images, files uploaded as links). */
  readonly folders: readonly string[];
}

// The folder each type keeps its own files in (a doc's images, any entity's file links), keyed by id.
const folderOf = (entityType: string, entityId: string): readonly string[] => {
  const folder = entityFileFolder(entityType, entityId);
  return folder ? [folder] : [];
};

// Rows that are attached to an entity and can have attachments of their own.
const ATTACHED_TYPES = ['DOC', 'NOTE', 'TODO', 'LINK', 'COMMENT'] as const;
type AttachedType = (typeof ATTACHED_TYPES)[number];

interface Ref {
  readonly entityType: string;
  readonly entityId: string;
}

/** Ids per statement: well under SQLite's 32,766 values, however many rows a delete reaches. */
export const CLEANUP_BATCH = 5000;

export const inBatches = <T>(items: readonly T[], size = CLEANUP_BATCH): T[][] => {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
};

/** Ids by type, in first-seen order. */
const idsByType = (refs: readonly Ref[]): Map<string, string[]> => {
  const byType = new Map<string, string[]>();
  for (const { entityType, entityId } of refs) {
    const ids = byType.get(entityType);
    if (ids) ids.push(entityId);
    else byType.set(entityType, [entityId]);
  }
  return byType;
};

/** The refs, one batch of at most CLEANUP_BATCH ids of one type at a time (mutable: Prisma's where-input types don't take readonly arrays). */
const refBatches = (refs: readonly Ref[]): { readonly entityType: string; readonly ids: string[] }[] =>
  [...idsByType(refs)].flatMap(([entityType, ids]) => inBatches(ids).map((batch) => ({ entityType, ids: batch })));

/**
 * Everything attached to the roots, at any depth: a note's comments, a todo's
 * tags, a doc's links, replies to a note. Each pass looks for what's attached to
 * the rows the last pass found, until a pass finds nothing new.
 */
export const collectAttached = async (
  reg: Pick<Registry, 'prisma'>,
  roots: readonly Ref[]
): Promise<{ readonly ids: Readonly<Record<AttachedType, readonly string[]>> }> => {
  const p = reg.prisma;
  const ids: Record<AttachedType, string[]> = { DOC: [], NOTE: [], TODO: [], LINK: [], COMMENT: [] };
  const seen = new Set(roots.map((r) => `${r.entityType}:${r.entityId}`));
  let frontier: readonly Ref[] = roots;

  while (frontier.length > 0) {
    const select = { id: true } as const;
    // One batch of ids per statement, so a pass that finds tens of thousands stays under SQLite's limit.
    const found = await Promise.all(refBatches(frontier).map(async ({ entityType: type, ids: batch }) => {
      const where = { entityType: type, entityId: { in: batch } };
      return Promise.all([
        p.doc.findMany({ where, select }),
        p.note.findMany({ where, select }),
        p.todo.findMany({ where, select }),
        p.link.findMany({ where, select }),
        p.comment.findMany({ where, select }),
        type === 'NOTE' ? p.note.findMany({ where: { parentId: { in: batch } }, select }) : Promise.resolve([])
      ]);
    }));
    const [docs, notes, todos, links, comments, replies] = [0, 1, 2, 3, 4, 5].map((i) => found.flatMap((rows) => rows[i]!)) as [
      { id: string }[], { id: string }[], { id: string }[], { id: string }[], { id: string }[], { id: string }[]
    ];

    const next: Ref[] = [];
    const add = (entityType: AttachedType, rows: readonly { readonly id: string }[]): void => {
      for (const { id } of rows) {
        const key = `${entityType}:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ids[entityType].push(id);
        next.push({ entityType, entityId: id });
      }
    };
    add('DOC', docs);
    add('NOTE', [...notes, ...replies]);
    add('TODO', todos);
    add('LINK', links);
    add('COMMENT', comments);
    frontier = next;
  }
  return { ids };
};

export const planEntityCleanup = async (
  reg: Pick<Registry, 'prisma'>,
  entityType: EntityType,
  entityId: string
): Promise<EntityCleanup> => {
  const p = reg.prisma;
  const root = { entityType, entityId };
  const { ids } = await collectAttached(reg, [root]);
  // The entity and everything attached to it, at any depth, are going.
  const going: Ref[] = [root, ...ATTACHED_TYPES.flatMap((type) => ids[type].map((id) => ({ entityType: type, entityId: id })))];
  const owned = { where: { ownerType: entityType, ownerId: entityId }, data: { ownerType: null, ownerId: null } };
  // Every statement takes one batch of ids, so a delete reaching tens of thousands of rows stays fast
  // and under SQLite's limit on values per statement.
  const byId = (type: AttachedType) => inBatches(ids[type]).map((batch) => ({ where: { id: { in: batch } } }));
  const attached = refBatches(going).map(({ entityType: type, ids: batch }) => ({ where: { entityType: type, entityId: { in: batch } } }));
  const relationEnds = refBatches(going).flatMap(({ entityType: type, ids: batch }) => [
    p.relation.deleteMany({ where: { fromType: type, fromId: { in: batch } } }),
    p.relation.deleteMany({ where: { toType: type, toId: { in: batch } } })
  ]);

  return {
    ops: [
      ...byId('DOC').map((args) => p.doc.deleteMany(args)),
      ...byId('NOTE').map((args) => p.note.deleteMany(args)),
      ...byId('TODO').map((args) => p.todo.deleteMany(args)),
      ...byId('LINK').map((args) => p.link.deleteMany(args)),
      ...byId('COMMENT').map((args) => p.comment.deleteMany(args)),
      ...attached.flatMap((args) => [p.tagAttachment.deleteMany(args), p.emoji.deleteMany(args), p.pageChat.deleteMany(args)]),
      ...relationEnds,
      p.goal.updateMany(owned),
      p.project.updateMany(owned),
      // A group's owner is a person (no FK, like the owners above).
      ...(entityType === 'PERSON' ? [p.group.updateMany({ where: { ownerId: entityId }, data: { ownerId: null } })] : [])
    ],
    folders: [...folderOf(entityType, entityId), ...ids.DOC.flatMap((id) => folderOf('DOC', id))]
  };
};

/**
 * Best effort: a file or folder that can't be removed is logged, not an error. A folder's
 * images go to the trash for a day first (`trashImages`), so text copied from the deleted doc
 * or page can still take them; everything else in it (its file links' files) goes now.
 */
export const removeFiles = async (
  reg: Pick<Registry, 'storage' | 'logger' | 'now'>,
  cleanup: Pick<EntityCleanup, 'folders'>
): Promise<void> => {
  for (const folder of cleanup.folders) {
    try {
      await trashImages(reg, folder);
      await reg.storage.deleteFolder(folder);
    } catch (error) {
      reg.logger.warn({ folder, error }, 'failed to delete the files of a deleted entity');
    }
  }
  await purgeTrash(reg);
};

/**
 * A project, goal or page and everything under it, at any depth, the root first. Deleting one
 * deletes its sub-projects, sub-goals or sub-pages with it.
 */
export const subtreeIds = async (
  reg: Pick<Registry, 'prisma'>,
  entityType: 'PROJECT' | 'GOAL' | 'PAGE',
  rootId: string
): Promise<readonly string[]> => {
  const ids = [rootId];
  const seen = new Set(ids);
  let frontier: string[] = [rootId];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const batch of inBatches(frontier)) {
      const where = { parentId: { in: batch } };
      const select = { id: true } as const;
      const rows = entityType === 'PROJECT'
        ? await reg.prisma.project.findMany({ where, select })
        : entityType === 'GOAL'
          ? await reg.prisma.goal.findMany({ where, select })
          : await reg.prisma.page.findMany({ where, select });
      for (const { id } of rows) {
        if (seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
        next.push(id);
      }
    }
    frontier = next;
  }
  return ids;
};

/** planEntityCleanup for several entities of one type at once (a project and its sub-projects). */
export const planEntitiesCleanup = async (
  reg: Pick<Registry, 'prisma'>,
  entityType: EntityType,
  ids: readonly string[]
): Promise<EntityCleanup> => {
  const plans = await Promise.all(ids.map((id) => planEntityCleanup(reg, entityType, id)));
  return { ops: plans.flatMap((p) => p.ops), folders: plans.flatMap((p) => p.folders) };
};
