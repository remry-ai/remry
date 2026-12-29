import { describe, it, expect } from 'vitest';
import { notebookModel, notInModelMessage, seedsForSections } from '../model';
import { DEFAULT_SETUP, SETUP_PRESETS, readSetup, type NotebookSetup } from '../setup';

const preset = (id: string): NotebookSetup => {
  const { pages, people } = SETUP_PRESETS.find((p) => p.id === id)!;
  return { pages, people: { shown: people, hidden: [] } };
};
const setup = (pages: NotebookSetup['pages'], shown: readonly string[] = []): NotebookSetup => ({ pages, people: { shown, hidden: [] } });
const labels = (s: NotebookSetup) => notebookModel(s).nav.map((n) => n.label);

describe('notebookModel', () => {
  it('has every page but the ones turned off', () => {
    expect(labels(preset('work'))).toEqual(['Home', 'People', 'Projects', 'Goals', 'Wiki', 'Todos']);
    expect(labels(preset('home'))).toEqual(['Home', 'People', 'Projects', 'Wiki', 'Todos']);
    expect(labels(setup([]))).toEqual(['Home', 'People', 'Wiki', 'Todos']);
  });

  it('knows what belongs to a page that\'s off', () => {
    const bare = notebookModel(setup([]));
    expect(['PERSON', 'GROUP', 'PAGE', 'TODO'].every((t) => bare.shows(t as 'PERSON'))).toBe(true);
    expect(['PROJECT', 'GOAL'].some((t) => bare.shows(t as 'PROJECT'))).toBe(false);
    expect(['project.get', 'goal.list', 'page.list', 'todo.list'].map(bare.procedureOwner)).toEqual(['projects', 'goals', null, null]);
    expect(['/app/projects/p1', '/app/goals', '/app/goalsx', '/app/wiki'].map(bare.routeOwner)).toEqual(['projects', 'goals', null, null]);
    expect(bare.typeOwner('GOAL')).toBe('goals');
    expect(notebookModel(preset('work')).routeOwner('/app/goals/g1')).toBeNull();
  });

  it('takes person fields from the People sections shown', () => {
    const fields = (shown: readonly string[]) => notebookModel(setup([], shown)).personFields.map((f) => f.key);
    expect(fields(['ORG_CHART'])).toEqual(['title', 'leadId']);
    expect(fields(['FRIENDS'])).toEqual(['knownAs', 'birthday']);
    expect(fields(['TEAM', 'SERVICE'])).toEqual([]);
  });

  it('says how to turn a page on without losing the other', () => {
    expect(notInModelMessage(notebookModel(setup(['projects'])), 'goals', 'goal.create')).toContain('pages ["projects","goals"]');
  });
});

describe('seedsForSections', () => {
  it('brings only what the sections need', () => {
    const work = seedsForSections(['ORG_CHART', 'DEPARTMENT', 'MY_KIND']);
    expect(work.groupKinds.map((k) => [k.key, k.exclusive])).toEqual([['DEPARTMENT', true]]);
    expect(work.personRelationKinds.map((k) => k.key)).toEqual(['LEAD_OF']);
    expect(seedsForSections(['FAMILY']).personRelationKinds.map((k) => k.key)).toContain('SIBLING_OF');
    expect(seedsForSections(['TEAM']).personRelationKinds).toEqual([]);
  });
});

describe('readSetup', () => {
  it('reads pages and People sections, dropping what it doesn\'t know', () => {
    expect(readSetup({ pages: ['goals', 'nope'], people: { shown: ['TEAM', 3, 'TEAM'], hidden: ['CLIENT'] }, profile: 'home' }))
      .toEqual({ pages: ['goals'], people: { shown: ['TEAM'], hidden: ['CLIENT'] } });
    expect(readSetup({ pages: [], people: {} })).toEqual(setup([]));
  });

  it('gives an older notebook what it showed', () => {
    expect(readSetup({ profile: 'home' })).toEqual(preset('home'));
    expect(readSetup({ profile: 'work' })).toEqual(DEFAULT_SETUP);
    expect(readSetup({})).toEqual(DEFAULT_SETUP);
    expect(readSetup({ sections: ['personal', 'goals', 'wiki'] })).toEqual(setup(['goals'], ['FAMILY', 'FRIENDS', 'SERVICE']));
  });
});
