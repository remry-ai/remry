// The Import popup's pure parts: which picked files it sends, the line saying what they are
// (from `entity.importPreview`), where it can go and what that does to each kind of item.
// The placement mirrors `placeItems` (`src/api/import/operations.ts`) for the import's top items.

import type { ImportPreview, ImportUnderType, ImportedKind } from '$shared/types/import';

export interface PickedFile {
  /** Its path in the import: its place in a dropped or picked folder, or its name. */
  readonly path: string;
  readonly file: File;
}

export const MARKDOWN_FILE = /\.(md|markdown)$/i;
export const IMAGE_FILE = /\.(png|jpe?g|gif|webp)$/i;
export const ZIP_FILE = /\.zip$/i;

/** A little under the server's limit for one request. */
export const MAX_IMPORT_BYTES = 17 * 1024 * 1024;

export type ImportPayload =
  | { readonly kind: 'zip'; readonly file: File }
  | { readonly kind: 'files'; readonly files: readonly PickedFile[] };

/** The files to send, or what to do instead. Files that aren't a .zip, markdown or an image are left out. */
export const importPayload = (picked: readonly PickedFile[]): { readonly ok: true; readonly value: ImportPayload } | { readonly ok: false; readonly error: string } => {
  const usable = picked.filter((p) => ZIP_FILE.test(p.path) || MARKDOWN_FILE.test(p.path) || IMAGE_FILE.test(p.path));
  const zips = usable.filter((p) => ZIP_FILE.test(p.path));
  if (zips.length > 1 || (zips.length === 1 && usable.length > 1)) return { ok: false, error: 'Import one .zip at a time, on its own.' };
  if (!usable.some((p) => ZIP_FILE.test(p.path) || MARKDOWN_FILE.test(p.path))) {
    return { ok: false, error: 'Nothing to import here. Choose a .zip, or .md files with their images, or drop a folder of them.' };
  }
  if (usable.reduce((sum, p) => sum + p.file.size, 0) > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'That is more than 17 MB. Import it in parts (a folder at a time), or leave out large images.' };
  }
  return { ok: true, value: zips.length ? { kind: 'zip', file: zips[0]!.file } : { kind: 'files', files: usable } };
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const NOUNS: Readonly<Record<ImportedKind, string>> = { PAGE: 'page', PROJECT: 'project', DOC: 'doc' };

/** "A Remry export of the project Apollo, with 3 docs and 2 sub-pages, and 4 images." */
export const describePreview = (preview: ImportPreview): string => {
  const { counts, tops } = preview;
  const total = counts.PAGE + counts.PROJECT + counts.DOC;
  const what = preview.source === 'remry' ? 'A Remry export' : preview.source === 'mixed' ? 'Markdown, partly a Remry export,' : 'Markdown';
  const kinds = (['PROJECT', 'PAGE', 'DOC'] as const).filter((k) => counts[k] > 0).map((k) => plural(counts[k], NOUNS[k]));
  const images = preview.images ? plural(preview.images, 'image') : '';
  if (tops.length === 1) {
    const top = tops[0]!;
    const rest = total - 1;
    const withs = [rest ? `${plural(rest, 'item')} under it` : '', images].filter(Boolean).join(' and ');
    return `${what} of the ${NOUNS[top.kind]} “${top.title}”${withs ? `, with ${withs}` : ''}.`;
  }
  return `${what}: ${kinds.join(', ').replace(/, ([^,]*)$/, ' and $1')}${images ? `, with ${images}` : ''}.`;
};

/** Where an import's top items can go: a page or project always, a person, group or goal when it has docs to hang there. */
export const underTypesFor = (preview: ImportPreview): readonly ImportUnderType[] =>
  preview.tops.some((t) => t.kind === 'DOC') ? ['PAGE', 'PROJECT', 'PERSON', 'GROUP', 'GOAL'] : ['PAGE', 'PROJECT'];

/**
 * What happens to the import's top items under `under` (null: the top level), as one line,
 * or null when everything simply goes there.
 */
export const placementNote = (preview: ImportPreview, under: { readonly type: ImportUnderType; readonly label: string } | null): string | null => {
  const has = (kind: ImportedKind): boolean => preview.tops.some((t) => t.kind === kind);
  const notes: string[] = [];
  if (!under) {
    if (has('DOC')) notes.push('Docs with no project in the import become wiki pages; put them under a project, person, group or goal to keep them docs.');
    return notes.length ? notes.join(' ') : null;
  }
  const at = `“${under.label}”`;
  if (under.type === 'PAGE') {
    if (has('PROJECT')) notes.push(`Projects can't go under a page: they go at the top of Projects.`);
    if (has('DOC')) notes.push(`Docs become sub-pages of ${at}.`);
  } else if (under.type === 'PROJECT') {
    if (has('PAGE')) notes.push(`Pages can't go under a project: they go at the top of the wiki.`);
    if (has('DOC')) notes.push(`Docs go on ${at}.`);
  } else {
    if (has('PAGE')) notes.push(`Pages go at the top of the wiki; only docs go on ${at}.`);
    if (has('PROJECT')) notes.push(`Projects go at the top of Projects.`);
  }
  return notes.length ? notes.join(' ') : null;
};
