import { describe, it, expect } from 'vitest';
import type { NotebookStore } from '$shared/notebooks/store.server';
import { DEFAULT_SETUP } from '$shared/modules/setup';
import type { NotebookInfo } from '$shared/types/notebook';
import { createNotebook, listNotebooks, renameNotebook, setDefaultNotebook, setNotebookPages, setPeopleSections } from '../operations';

const memoryStore = (initial: readonly NotebookInfo[], defaultId: string | null): NotebookStore => {
  const notebooks = [...initial];
  let currentDefault = defaultId;
  return {
    list: async () => [...notebooks],
    create: async (notebook) => {
      notebooks.push(notebook);
    },
    rename: async (id, name) => {
      const i = notebooks.findIndex((n) => n.id === id);
      notebooks[i] = { ...notebooks[i]!, name };
    },
    setSetup: async (id, setup) => {
      const i = notebooks.findIndex((n) => n.id === id);
      notebooks[i] = { ...notebooks[i]!, ...setup };
    },
    getDefault: async () => currentDefault,
    setDefault: async (id) => {
      currentDefault = id;
    }
  };
};

const WORK: NotebookInfo = { id: 'work-work', name: 'Work', ...DEFAULT_SETUP, createdAt: '2026-01-01T00:00:00.000Z' };
const GARDEN: NotebookInfo = { id: 'garden', name: 'Garden', pages: ['projects'], people: { shown: ['FAMILY'], hidden: [] }, createdAt: '2026-02-01T00:00:00.000Z' };

const deps = () => ({ notebooks: memoryStore([WORK, GARDEN], 'work-work'), now: () => new Date('2026-09-13T12:00:00Z') });

describe('notebook operations', () => {
  it('lists notebooks, marking the current one and the default', async () => {
    const result = await listNotebooks(deps(), 'garden');
    expect(result.ok && result.value.map((n) => [n.id, n.isCurrent, n.isDefault])).toEqual([
      ['work-work', false, true],
      ['garden', true, false]
    ]);
  });

  it('creates a notebook with an id made from its name, or the id given', async () => {
    const d = deps();
    const made = await createNotebook(d, { name: '  Side Project ' });
    expect(made.ok && made.value).toEqual({ id: 'side-project', name: 'Side Project', ...DEFAULT_SETUP, createdAt: '2026-09-13T12:00:00.000Z' });
    const given = await createNotebook(d, { name: 'Allotment', id: 'plot' });
    expect(given.ok && given.value.id).toBe('plot');
    expect((await d.notebooks.list()).map((n) => n.id)).toEqual(['work-work', 'garden', 'side-project', 'plot']);
  });

  it('makes an id that is free, and one for a name with no letters or digits', async () => {
    const d = { ...deps(), notebooks: memoryStore([{ ...GARDEN, name: 'Allotment' }], null) };
    const made = await createNotebook(d, { name: 'Garden' });
    expect(made.ok && made.value.id).toBe('garden-2');
    const symbols = await createNotebook(d, { name: '🙂' });
    expect(symbols.ok && symbols.value.id).toBe('notebook');
  });

  it('refuses duplicate ids and names, and bad ids', async () => {
    const message = async (input: { name: string; id?: string }) => {
      const result = await createNotebook(deps(), input);
      return result.ok ? 'ok' : result.error.message;
    };
    expect(await message({ name: 'Other garden', id: 'garden' })).toContain('already a notebook with id "garden"');
    expect(await message({ name: 'GARDEN', id: 'garden-2' })).toContain('already a notebook named "Garden"');
    expect(await message({ name: 'Plot', id: '../plot' })).toContain('"../plot" can\'t be a notebook id');
    expect(await message({ name: '   ' })).toBe('Give the notebook a name');
  });

  it('renames a notebook, but not onto another notebook\'s name', async () => {
    const d = deps();
    expect(await renameNotebook(d, 'garden', 'Allotment')).toEqual({ ok: true, value: { ...GARDEN, name: 'Allotment' } });
    const clash = await renameNotebook(d, 'garden', 'work');
    expect(!clash.ok && clash.error.message).toContain('already a notebook named "Work"');
    const missing = await renameNotebook(d, 'nope', 'Nope');
    expect(!missing.ok && missing.error.message).toBe('There is no notebook "nope". Notebooks: work-work, garden.');
  });

  it('sets the default only to a notebook that exists', async () => {
    const d = deps();
    expect((await setDefaultNotebook(d, 'garden')).ok).toBe(true);
    expect(await d.notebooks.getDefault()).toBe('garden');
    expect((await setDefaultNotebook(d, 'nope')).ok).toBe(false);
    expect(await d.notebooks.getDefault()).toBe('garden');
  });

  it('sets up a new notebook with its pages, and its People sections in order', async () => {
    const seeded: string[] = [];
    const d = { ...deps(), seedSections: async (id: string, keys: readonly string[]) => { seeded.push(`${id}:${keys.join('+')}`); } };
    await createNotebook(d, { name: 'Office' });
    const mixed = await createNotebook(d, { name: 'Mixed', pages: ['goals', 'projects'], people: ['FRIENDS', 'ORG_CHART', 'FRIENDS'] });
    expect(mixed.ok && [mixed.value.pages, mixed.value.people]).toEqual([['projects', 'goals'], { shown: ['FRIENDS', 'ORG_CHART'], hidden: [] }]);
    const bad = await createNotebook(d, { name: 'Bad', people: ['TEAMS'] });
    expect(!bad.ok && bad.error.message).toContain('There is no People section "TEAMS". Sections: ORG_CHART, TEAM');
    expect(seeded).toEqual(['office:ORG_CHART+DEPARTMENT+TEAM+VENDOR+CLIENT', 'mixed:FRIENDS+ORG_CHART']);
  });

  it('turns pages on and off, leaving the People sections alone', async () => {
    const d = deps();
    expect(await setNotebookPages(d, 'work-work', ['goals'])).toEqual({ ok: true, value: { ...WORK, pages: ['goals'] } });
    expect((await d.notebooks.list())[0]).toEqual({ ...WORK, pages: ['goals'] });
    expect((await setNotebookPages(d, 'nope', [])).ok).toBe(false);
  });

  it('orders the People sections, hides the kinds left out, and seeds only what\'s new', async () => {
    const seeded: (readonly string[])[] = [];
    const d = {
      ...deps(),
      kindsOf: async () => ['TEAM', 'DEPARTMENT', 'VENDOR', 'CLIENT', 'CLUB'],
      seedSections: async (_id: string, keys: readonly string[]) => { seeded.push(keys); }
    };
    const people = { shown: ['CLUB', 'TEAM', 'ORG_CHART', 'FAMILY'], hidden: ['DEPARTMENT', 'VENDOR', 'CLIENT'] };
    expect(await setPeopleSections(d, 'work-work', people.shown)).toEqual({ ok: true, value: { ...WORK, people } });
    expect((await d.notebooks.list())[0]?.people).toEqual(people);
    expect(seeded).toEqual([['CLUB', 'FAMILY']]);
    const bad = await setPeopleSections(d, 'work-work', ['NOPE']);
    expect(!bad.ok && bad.error.message).toContain('There is no People section "NOPE"');
  });
});
