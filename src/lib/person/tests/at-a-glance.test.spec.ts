import { describe, expect, it } from 'vitest';
import { glanceItems, GLANCE_NOTES } from '../at-a-glance';

const note = (id: string, day: number, parentId: string | null = null) => ({
  id, content: `note ${id}`, createdAt: `2026-12-0${day}T10:00:00Z`, parentId
});
const doc = (id: string, isSync: boolean, content = 'Some text') => ({ id, isSync, content });

describe('glanceItems', () => {
  it('keeps open todos, the newest notes without replies, and the brief', () => {
    const glance = glanceItems({
      notes: [note('a', 1), note('b', 4), note('reply', 9, 'b'), note('c', 3), note('d', 2)],
      todos: [{ status: 'PENDING' as const }, { status: 'COMPLETE' as const }, { status: 'ACTIVE' as const }, { status: 'CANCELLED' as const }],
      docs: [doc('plain', false), doc('brief', true)]
    });
    expect(glance.openTodos.map((t) => t.status)).toEqual(['PENDING', 'ACTIVE']);
    expect(glance.notes.map((n) => n.id)).toEqual(['b', 'c', 'd']);
    expect(glance.notes).toHaveLength(GLANCE_NOTES);
    expect(glance.noteCount).toBe(4);
    expect(glance.lastNoteAt?.toISOString()).toBe('2026-12-04T10:00:00.000Z');
    expect(glance.brief?.id).toBe('brief');
    expect(glance.empty).toBe(false);
  });

  it('leaves out a brief with no text yet, and is empty with nothing to show', () => {
    const glance = glanceItems({ notes: [], todos: [{ status: 'COMPLETE' as const }], docs: [doc('brief', true, '  \n')] });
    expect(glance.brief).toBeNull();
    expect(glance.lastNoteAt).toBeNull();
    expect(glance.empty).toBe(true);
  });
});
