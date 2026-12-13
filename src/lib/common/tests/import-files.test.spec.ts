import { describe, expect, it } from 'vitest';
import type { ImportPreview } from '$shared/types/import';
import { describePreview, importPayload, placementNote, underTypesFor, type PickedFile } from '../import-files';

const file = (path: string, size = 10): PickedFile => ({ path, file: { size } as File });

const preview = (over: Partial<ImportPreview>): ImportPreview => ({
  source: 'markdown', tops: [], counts: { PAGE: 0, PROJECT: 0, DOC: 0 }, images: 0, existing: 0, ignored: [], ...over
});

describe('importPayload', () => {
  it('sends a .zip on its own, or markdown with its images, leaving other files out', () => {
    expect(importPayload([file('export.zip')])).toMatchObject({ ok: true, value: { kind: 'zip' } });
    const loose = importPayload([file('A.md'), file('img/a.png'), file('notes.txt')]);
    expect(loose.ok && loose.value.kind === 'files' && loose.value.files.map((f) => f.path)).toEqual(['A.md', 'img/a.png']);
  });

  it('refuses two zips, a zip with other files, images alone and too much', () => {
    expect(importPayload([file('a.zip'), file('b.zip')]).ok).toBe(false);
    expect(importPayload([file('a.zip'), file('A.md')]).ok).toBe(false);
    expect(importPayload([file('a.png')]).ok).toBe(false);
    expect(importPayload([file('A.md', 18 * 1024 * 1024)]).ok).toBe(false);
  });
});

describe('describePreview', () => {
  it('names a single top item and what is under it', () => {
    const p = preview({ source: 'remry', tops: [{ kind: 'PROJECT', title: 'Apollo', bodyType: 'doc' }], counts: { PROJECT: 1, DOC: 3, PAGE: 0 }, images: 2 });
    expect(describePreview(p)).toBe('A Remry export of the project “Apollo”, with 3 items under it and 2 images.');
  });

  it('counts each kind when there are several top items', () => {
    const tops = [{ kind: 'PAGE' as const, title: 'A', bodyType: 'doc' }, { kind: 'PAGE' as const, title: 'B', bodyType: 'doc' }];
    expect(describePreview(preview({ tops, counts: { PAGE: 2, PROJECT: 0, DOC: 0 } }))).toBe('Markdown: 2 pages.');
  });
});

describe('where an import goes', () => {
  const pages = preview({ tops: [{ kind: 'PAGE', title: 'A', bodyType: 'doc' }] });
  const docs = preview({ source: 'remry', tops: [{ kind: 'DOC', title: 'Plan', bodyType: 'doc' }, { kind: 'PROJECT', title: 'P', bodyType: 'doc' }] });

  it('offers people, groups and goals only for docs', () => {
    expect(underTypesFor(pages)).toEqual(['PAGE', 'PROJECT']);
    expect(underTypesFor(docs)).toContain('PERSON');
  });

  it('says what does not simply go where it is put', () => {
    expect(placementNote(pages, null)).toBeNull();
    expect(placementNote(pages, { type: 'PAGE', label: 'Wiki home' })).toBeNull();
    expect(placementNote(pages, { type: 'PROJECT', label: 'P' })).toContain('Pages can\'t go under a project');
    expect(placementNote(docs, null)).toContain('become wiki pages');
    expect(placementNote(docs, { type: 'PAGE', label: 'Home' })).toBe('Projects can\'t go under a page: they go at the top of Projects. Docs become sub-pages of “Home”.');
  });
});
