import { describe, it, expect } from 'vitest';
import type { NotebookStore } from '$shared/notebooks/store.server';
import { DEFAULT_SECTIONS } from '$shared/modules/sections';
import type { NotebookInfo } from '$shared/types/notebook';
import { createNotebook, listNotebooks, renameNotebook, setDefaultNotebook, setNotebookSections } from '../operations';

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
    setSections: async (id, sections) => {
      const i = notebooks.findIndex((n) => n.id === id);
      notebooks[i] = { ...notebooks[i]!, sections };
    },
    getDefault: async () => currentDefault,
    setDefault: async (id) => {
      currentDefault = id;
    }
  };
};

const WORK: NotebookInfo = { id: 'work-work', name: 'Work', sections: DEFAULT_SECTIONS, createdAt: '2026-01-01T00:00:00.000Z' };
const GARDEN: NotebookInfo = { id: 'garden', name: 'Garden', sections: ['projects', 'wiki', 'todos', 'personal'], createdAt: '2026-02-01T00:00:00.000Z' };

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
    expect(made.ok && made.value).toEqual({ id: 'side-project', name: 'Side Project', sections: DEFAULT_SECTIONS, createdAt: '2026-09-13T12:00:00.000Z' });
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

  it('sets up a new notebook for its sections, kept in order', async () => {
    const seeded: string[] = [];
    const d = { ...deps(), setUpModules: async (id: string, added: readonly string[]) => { seeded.push(`${id}:${added.join('+')}`); } };
    await createNotebook(d, { name: 'Office' });
    const mixed = await createNotebook(d, { name: 'Mixed', sections: ['personal', 'goals'] });
    expect(mixed.ok && mixed.value.sections).toEqual(['goals', 'personal']);
    const bare = await createNotebook(d, { name: 'Bare', sections: [] });
    expect(bare.ok && bare.value.sections).toEqual([]);
    expect(seeded).toEqual(['office:org+projects+goals+wiki+todos', 'mixed:goals+personal', 'bare:']);
  });

  it('replaces a notebook\'s sections, setting up only the ones just turned on', async () => {
    const seeded: (readonly string[])[] = [];
    const d = { ...deps(), setUpModules: async (_id: string, added: readonly string[]) => { seeded.push(added); } };
    expect(await setNotebookSections(d, 'work-work', ['personal', 'org'])).toEqual({ ok: true, value: { ...WORK, sections: ['org', 'personal'] } });
    expect((await d.notebooks.list()).find((n) => n.id === 'work-work')?.sections).toEqual(['org', 'personal']);
    expect(seeded).toEqual([['personal']]);
    expect((await setNotebookSections(d, 'nope', [])).ok).toBe(false);
  });
});
