import type { Registry } from '$shared/registry';
import { ok, err, type Result } from '$shared/utils';
import { ensureAttachable, ensureWritable, loadArchivedIds, notAttachedToArchived } from '$api/_archive';
import type { EntityType } from '$shared/types/enums';
import { acceptsDocs, docPath, entityPath } from '$shared/utils/entity';
import { resolveEntityLabel, resolveEntityLabels } from '$api/_entity-labels';
import { planEntityCleanup, removeFiles } from '$api/_entity-cleanup';
import { EDITOR_IMAGE_SPEC, EDITOR_IMAGE_TYPES, adoptForeignImages, insertImageMarkdown, insertRefusal, storeImageBytes, tidyEditorImages, type EditorImageType, type ImageUpload, type UploadedImage } from '$api/_images';
import { defaultImageSourceDeps, loadImageSource, type ImageSourceDeps } from '$api/_image-source';
import { syncMentions } from '$api/relation/mentions';
import { loadSyncNeeds, syncNeedKey } from '$api/_last-sync';
import { readLastSync } from '$shared/utils/sync-state';
import type { LastSync, SyncNeed } from '$shared/types/sync-now';
import { asBodyType, type BodyType } from '$shared/types/body-types';
import { isSyncHolder } from '$shared/utils/file-links';
import { linkedText, planBodyUpdate, prepareContent } from '$api/_body';

// ----- Types -----

export interface DocSummary {
  readonly id: string;
  readonly title: string;
  /** What content holds: markdown, a spreadsheet's JSON or a drawing's JSON. */
  readonly bodyType: BodyType;
  readonly content: string;
  /** A sync doc's prompt: what to pull from its entity's sources. Null for an ordinary doc. */
  readonly prompt: string | null;
  /** Its entity's one sync doc: written only from the entity's sources (sync.save, Sync now), never by hand. */
  readonly isSync: boolean;
  /** A sync doc's last sync: when, by what (the app's Sync now or Claude) and how it went. Null if never. */
  readonly lastSync: LastSync | null;
  /** When the user asked Claude in the app to sync it, still waiting; null when not. */
  readonly syncRequestedAt: Date | null;
  /** False while a sync doc's sync is paused (sync.setActive); true for any other doc. */
  readonly syncActive: boolean;
  readonly sortOrder: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DocListItem extends DocSummary {
  /** Why a sync doc wants syncing (never synced, last sync failed, over a week old); null when it doesn't. */
  readonly syncNeed: SyncNeed | null;
}

export interface DocDetail extends DocSummary {
  readonly entityType: EntityType;
  readonly entityId: string;
  /** Name or title of the entity the doc is attached to; null if it's gone. */
  readonly entityName: string | null;
  readonly entityPath: string;
}

// ----- Operations -----

export const getDoc = async (
  reg: Pick<Registry, 'prisma'>,
  id: string
): Promise<Result<DocDetail>> => {
  const doc = await reg.prisma.doc.findUnique({ where: { id } });
  if (!doc) return err(new Error('Doc not found'));
  const entityType = doc.entityType as EntityType;
  return ok({
    id: doc.id,
    title: doc.title,
    bodyType: asBodyType(doc.bodyType),
    content: doc.content,
    prompt: doc.prompt,
    isSync: doc.syncHolder !== null,
    lastSync: readLastSync(doc),
    syncRequestedAt: doc.syncRequestedAt,
    syncActive: doc.syncActive,
    sortOrder: doc.sortOrder,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    entityType,
    entityId: doc.entityId,
    entityName: await resolveEntityLabel(reg, entityType, doc.entityId),
    entityPath: entityPath(entityType, doc.entityId)
  });
};

export const listDocs = async (
  reg: Pick<Registry, 'prisma' | 'now'>,
  entityType: EntityType,
  entityId: string
): Promise<Result<readonly DocListItem[]>> => {
  const docs = await reg.prisma.doc.findMany({
    where: { entityType, entityId },
    orderBy: { sortOrder: 'asc' }
  });
  // The sync doc is always first: it belongs to the entity rather than sitting among its docs.
  const ordered = [...docs.filter((d) => d.syncHolder), ...docs.filter((d) => !d.syncHolder)];
  const summaries = ordered.map((doc) => ({
    id: doc.id,
    title: doc.title,
    bodyType: asBodyType(doc.bodyType),
    content: doc.content,
    prompt: doc.prompt,
    isSync: doc.syncHolder !== null,
    lastSync: readLastSync(doc),
    syncRequestedAt: doc.syncRequestedAt,
    syncActive: doc.syncActive,
    sortOrder: doc.sortOrder,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  }));
  const needs = isSyncHolder(entityType)
    ? await loadSyncNeeds(reg, summaries.filter((d) => d.isSync).map((d) => ({ entityType: 'DOC' as const, id: d.id, holder: { entityType, entityId }, lastSync: d.lastSync, requestedAt: d.syncRequestedAt, active: d.syncActive })))
    : new Map<string, SyncNeed | null>();
  return ok(summaries.map((d) => ({ ...d, syncNeed: needs.get(syncNeedKey('DOC', d.id)) ?? null })));
};

export interface DocTitle {
  readonly id: string;
  readonly title: string;
  /** The entity it's attached to, by name; null if it's gone. */
  readonly entityName: string | null;
  /** Opens the doc on its entity's page. */
  readonly path: string;
}

/** Every doc's title and where it opens, without content: the ⌘K finder's `doc:` list. Docs on archived entities are left out. */
export const listDocTitles = async (reg: Pick<Registry, 'prisma'>): Promise<Result<readonly DocTitle[]>> => {
  const archived = await loadArchivedIds(reg);
  const docs = await reg.prisma.doc.findMany({
    where: notAttachedToArchived(archived),
    select: { id: true, title: true, entityType: true, entityId: true },
    orderBy: { updatedAt: 'desc' }
  });
  const labels = await resolveEntityLabels(reg, docs.map((d) => ({ entityType: d.entityType as EntityType, entityId: d.entityId })));
  return ok(docs.map((d) => ({
    id: d.id,
    title: d.title,
    entityName: labels.labelOf(d.entityType as EntityType, d.entityId),
    path: docPath(d.entityType as EntityType, d.entityId, d.id)
  })));
};

export const addDoc = async (
  reg: Pick<Registry, 'prisma'>,
  entityType: EntityType,
  entityId: string,
  input: { readonly title: string; readonly bodyType?: BodyType }
): Promise<Result<{ readonly id: string; readonly path: string }>> => {
  if (!acceptsDocs(entityType)) {
    return err(new Error("Wiki pages don't take docs. Write it into the page's content with page.update, or add a sub-page with page.create --parentId <pageId>."));
  }
  const writable = await ensureAttachable(reg, entityType, entityId);
  if (!writable.ok) return err(writable.error);
  const bodyType = input.bodyType ?? 'doc';
  // An empty spreadsheet or drawing, in the shape its editor reads.
  const content = prepareContent(bodyType, '');
  if (!content.ok) return err(content.error);
  const maxOrder = await reg.prisma.doc.aggregate({
    where: { entityType, entityId },
    _max: { sortOrder: true }
  });
  const doc = await reg.prisma.doc.create({
    data: {
      entityType,
      entityId,
      title: input.title,
      bodyType,
      content: content.value,
      sortOrder: (maxOrder._max.sortOrder ?? 0) + 1
    }
  });
  return ok({ id: doc.id, path: docPath(entityType, entityId, doc.id) });
};

/**
 * Adds a doc and, with `content`, writes it in the same call (checked as doc.update checks it).
 * Content that's refused leaves no empty doc behind.
 */
export const addDocWithContent = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now' | 'uuid'>,
  entityType: EntityType,
  entityId: string,
  input: { readonly title: string; readonly bodyType?: BodyType; readonly content?: string }
): Promise<Result<{ readonly id: string }>> => {
  const added = await addDoc(reg, entityType, entityId, input);
  if (!added.ok || input.content === undefined || input.content === '') return added;
  const written = await updateDoc(reg, added.value.id, { content: input.content });
  if (written.ok) return added;
  await removeDoc(reg, added.value.id);
  return err(written.error);
};

export interface UpdateDocInput {
  readonly title?: string;
  readonly content?: string;
  /** Makes it a document, a spreadsheet or a drawing; only while it's empty. */
  readonly bodyType?: BodyType;
  /** Moves the doc to another entity (both together). It keeps its id, so its images, links, notes and PDF go with it. */
  readonly entityType?: EntityType;
  readonly entityId?: string;
}

/** What a doc can move to: the entities whose pages show docs. */
export const DOC_HOLDERS: readonly EntityType[] = ['PERSON', 'GROUP', 'PROJECT', 'GOAL'];

/** Where a moved doc goes, checked: both ends given, an entity that takes docs, there and writable. */
const moveTarget = async (
  reg: Pick<Registry, 'prisma'>,
  input: UpdateDocInput
): Promise<Result<{ readonly entityType: EntityType; readonly entityId: string; readonly sortOrder: number } | null>> => {
  if (input.entityType === undefined && input.entityId === undefined) return ok(null);
  if (input.entityType === undefined || input.entityId === undefined) {
    return err(new Error('To move a doc, give both entityType and entityId (the entity it moves to).'));
  }
  if (!DOC_HOLDERS.includes(input.entityType)) {
    return err(new Error(input.entityType === 'PAGE'
      ? "Wiki pages don't take docs. To turn the doc into a page, entity.convert --entityType DOC --id <doc> --to PAGE."
      : `A doc moves to a person, group, project or goal, not a ${input.entityType.toLowerCase()}.`));
  }
  const attachable = await ensureAttachable(reg, input.entityType, input.entityId);
  if (!attachable.ok) return err(attachable.error);
  // Last among the docs already there.
  const last = await reg.prisma.doc.findFirst({
    where: { entityType: input.entityType, entityId: input.entityId },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true }
  });
  return ok({ entityType: input.entityType, entityId: input.entityId, sortOrder: (last?.sortOrder ?? -1) + 1 });
};

/** Why a sync doc can't be changed by hand, and what to do instead. */
export const syncDocReadOnly = async (
  reg: Pick<Registry, 'prisma'>,
  doc: { readonly entityType: string; readonly entityId: string }
): Promise<Error> => {
  const label = await resolveEntityLabel(reg, doc.entityType as EntityType, doc.entityId);
  return new Error(`This is ${label ? `${label}'s` : 'its entity\'s'} sync doc: only a sync or Claude writes it, not the editor. Change what it pulls with its prompt (sync.setPrompt) or its sources, sync it, or ask Claude to rewrite it. Its title and place stay as they are. To edit it by hand, clear its prompt: it stays as an ordinary doc.`);
};

export interface WriteOptions {
  /**
   * Written by a sync (saveSyncText) or by Claude through its tools (the CLI and MCP server, a
   * `tool` surface): the only writers of a sync doc's text and images. The app's editor isn't one.
   */
  readonly fromSync?: boolean;
}

export const updateDoc = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now' | 'uuid'>,
  id: string,
  input: UpdateDocInput,
  options: WriteOptions = {}
): Promise<Result<{ readonly id: string; readonly path: string }>> => {
  const existing = await reg.prisma.doc.findUnique({ where: { id } });
  if (!existing) return err(new Error('Doc not found'));
  const writable = await ensureWritable(reg, existing.entityType, existing.entityId);
  if (!writable.ok) return err(writable.error);
  // A sync takes only new text: its title, type and entity stay as they are.
  const syncWrite = options.fromSync && input.title === undefined && input.bodyType === undefined && input.entityType === undefined && input.entityId === undefined;
  if (existing.syncHolder && !syncWrite) return err(await syncDocReadOnly(reg, existing));
  const body = planBodyUpdate('doc', existing, input);
  if (!body.ok) return err(body.error);
  const { bodyType, typeChanged } = body.value;
  const prepared = body.value.content;
  const move = await moveTarget(reg, input);
  if (!move.ok) return err(move.error);
  // Images shown from another doc's or page's folder get a copy here, so deleting that one can't lose them.
  const content = prepared === undefined || bodyType !== 'doc' ? prepared : await adoptForeignImages(reg, `docs/${id}`, prepared);

  await reg.prisma.doc.update({
    where: { id },
    data: {
      ...(input.title !== undefined && { title: input.title }),
      ...(content !== undefined && { content }),
      ...(typeChanged && { bodyType }),
      ...(move.value && move.value)
    }
  });
  if (content !== undefined) {
    // A spreadsheet or drawing has no links or images in its text; a checklist's links are its linked items.
    await syncMentions(reg, { entityType: 'DOC', entityId: id }, linkedText(bodyType, content));
    await tidyEditorImages(reg, `docs/${id}`, linkedText(bodyType, content));
  }
  // Where it is now: on the entity it moved to, if it moved.
  return ok({ id, path: docPath(move.value?.entityType ?? (existing.entityType as EntityType), move.value?.entityId ?? existing.entityId, id) });
};

/** Also deletes what's attached to the doc (its file links among them), its relations, and its folder once the rows are gone. */
export const removeDoc = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now'>,
  id: string
): Promise<Result<{ readonly deleted: true }>> => {
  const existing = await reg.prisma.doc.findUnique({ where: { id } });
  if (!existing) return err(new Error('Doc not found'));
  const writable = await ensureWritable(reg, existing.entityType, existing.entityId);
  if (!writable.ok) return err(writable.error);
  if (existing.syncHolder) {
    return err(new Error('This is its entity\'s sync doc. To remove it, clear the entity\'s prompt (sync.setPrompt --prompt null), which leaves it an ordinary doc, then delete that.'));
  }

  const cleanup = await planEntityCleanup(reg, 'DOC', id);
  await reg.prisma.$transaction([...cleanup.ops, reg.prisma.doc.delete({ where: { id } })]);
  await removeFiles(reg, cleanup);
  return ok({ deleted: true as const });
};

export const reorderDocs = async (
  reg: Pick<Registry, 'prisma'>,
  entityType: EntityType,
  entityId: string,
  docIds: readonly string[]
): Promise<Result<{ readonly reordered: true }>> => {
  const writable = await ensureWritable(reg, entityType, entityId);
  if (!writable.ok) return err(writable.error);
  await reg.prisma.$transaction(
    docIds.map((id, i) =>
      reg.prisma.doc.update({ where: { id }, data: { sortOrder: i } })
    )
  );
  return ok({ reordered: true as const });
};

export const DOC_IMAGE_TYPES = EDITOR_IMAGE_TYPES;
export type DocImageType = EditorImageType;

export const uploadDocImage = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now' | 'uuid'>,
  docId: string,
  dataBase64: string,
  options: WriteOptions = {}
): Promise<Result<UploadedImage>> => addDocImage(reg, docId, { source: { dataBase64 } }, options);

/**
 * Stores an image on a doc, from base64, a file or a URL (`loadImageSource`), and with insert
 * append or prepend saves the doc's text with its markdown added (as doc.update would).
 */
export const addDocImage = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now' | 'uuid'>,
  docId: string,
  upload: ImageUpload,
  options: WriteOptions = {},
  deps: ImageSourceDeps = defaultImageSourceDeps
): Promise<Result<UploadedImage>> => {
  const existing = await reg.prisma.doc.findUnique({ where: { id: docId } });
  if (!existing) return err(new Error('Doc not found'));
  const writable = await ensureWritable(reg, existing.entityType, existing.entityId);
  if (!writable.ok) return err(writable.error);
  if (existing.syncHolder && !options.fromSync) return err(await syncDocReadOnly(reg, existing));
  const refusal = insertRefusal(
    { bodyType: asBodyType(existing.bodyType), isSync: !!existing.syncHolder, readOnly: existing.syncHolder ? (await syncDocReadOnly(reg, existing)).message : '' },
    upload.insert
  );
  if (refusal) return err(new Error(refusal));

  const image = await loadImageSource(upload.source, EDITOR_IMAGE_SPEC, deps);
  if (!image.ok) return err(image.error);
  const stored = await storeImageBytes(reg, `docs/${docId}`, image.value, upload.alt);
  if (!upload.insert || upload.insert === 'none') return ok(stored);

  const saved = await updateDoc(reg, docId, { content: insertImageMarkdown(existing.content, stored.markdown, upload.insert) }, options);
  if (!saved.ok) {
    await reg.storage.deleteObject(stored.key);
    return err(saved.error);
  }
  return ok({ ...stored, inserted: true as const });
};
