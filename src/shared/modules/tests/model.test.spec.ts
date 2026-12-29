import { describe, it, expect } from 'vitest';
import { notebookModel, notInModelMessage } from '../model';
import { SECTION_PRESETS, readSections } from '../sections';

const preset = (id: string) => SECTION_PRESETS.find((p) => p.id === id)!.sections;

describe('notebookModel', () => {
  it('gives the Work preset the org chart and goals', () => {
    const work = notebookModel(preset('work'));
    expect(work.modules).toEqual(['org', 'projects', 'goals', 'wiki', 'todos']);
    expect(work.nav.map((n) => n.label)).toEqual(['Home', 'Org', 'Projects', 'Goals', 'Wiki', 'Todos']);
    expect(work.shows('GOAL')).toBe(true);
    expect(work.personFields.map((f) => f.key)).toEqual(['title', 'leadId']);
    expect(work.groupKinds.map((k) => [k.key, k.exclusive, k.external])).toEqual([
      ['TEAM', false, false], ['DEPARTMENT', true, false], ['VENDOR', false, true], ['CLIENT', false, true]
    ]);
    expect(work.personRelationKinds.map((k) => k.key)).toEqual(['LEAD_OF']);
    expect(work.personRelationKinds[0]?.exclusive).toBe(true);
    expect(work.routeOwner('/app/goals/g1')).toBeNull();
    expect(work.procedureOwner('goal.create')).toBeNull();
  });

  it('gives the Home preset personal life and no goals', () => {
    const home = notebookModel(preset('home'));
    expect(home.nav.map((n) => n.label)).toEqual(['Home', 'People', 'Groups', 'Projects', 'Wiki', 'Todos']);
    expect(home.shows('GOAL')).toBe(false);
    expect(home.shows('GROUP')).toBe(true);
    expect(home.personFields.map((f) => f.key)).toEqual(['knownAs', 'birthday']);
    expect(home.groupKinds.map((k) => [k.key, k.external])).toEqual([['FAMILY', false], ['FRIENDS', false], ['SERVICE', true]]);
    expect(home.personRelationKinds.map((k) => k.key)).toContain('SIBLING_OF');
    expect(home.personRelationKinds.map((k) => k.key)).not.toContain('LEAD_OF');
    expect(home.homeWidgets).toEqual(['birthdays']);
    expect(home.routeOwner('/app/goals')).toBe('goals');
    expect(home.routeOwner('/app/orgmap')).toBe('org');
    expect(home.routeOwner('/app/goalsx')).toBeNull();
    expect(home.procedureOwner('goal.create')).toBe('goals');
    expect(home.procedureOwner('group.create')).toBeNull();
  });

  it('takes any mix of sections, in nav order', () => {
    const mixed = notebookModel(['personal', 'goals', 'org']);
    expect(mixed.modules).toEqual(['org', 'goals', 'personal']);
    expect(mixed.nav.map((n) => n.label)).toEqual(['Home', 'Org', 'Goals']);
    expect(mixed.personFields.map((f) => f.key)).toEqual(['title', 'leadId', 'knownAs', 'birthday']);
  });

  it('keeps people and groups, and nothing else, with every section off', () => {
    const bare = notebookModel([]);
    expect(bare.nav.map((n) => n.label)).toEqual(['Home', 'People', 'Groups']);
    expect(['PERSON', 'GROUP', 'DOC', 'NOTE'].every((t) => bare.shows(t as 'PERSON'))).toBe(true);
    expect(['PROJECT', 'GOAL', 'PAGE', 'TODO'].some((t) => bare.shows(t as 'PROJECT'))).toBe(false);
    expect(['project.get', 'page.list', 'todo.create', 'home.todos'].map(bare.procedureOwner)).toEqual(['projects', 'wiki', 'todos', 'todos']);
    expect(['/app/projects/p1', '/app/wiki', '/app/todos'].map(bare.routeOwner)).toEqual(['projects', 'wiki', 'todos']);
    expect(bare.typeOwner('PAGE')).toBe('wiki');
    expect(bare.typeOwner('NOTE')).toBeNull();
  });

  it('says how to turn a section on without losing the others', () => {
    expect(notInModelMessage(notebookModel(['todos', 'org']), 'goals', 'goal.create')).toContain('sections ["org","goals","todos"]');
  });
});

describe('readSections', () => {
  it('reads sections, dropping unknown ones', () => {
    expect(readSections({ sections: ['todos', 'nope', 'org'], profile: 'home' })).toEqual(['org', 'todos']);
    expect(readSections({ sections: [] })).toEqual([]);
  });

  it('gives a notebook from before sections what its profile showed', () => {
    expect(readSections({ profile: 'home' })).toEqual(preset('home'));
    expect(readSections({ profile: 'work' })).toEqual(preset('work'));
    expect(readSections({})).toEqual(preset('work'));
  });
});
