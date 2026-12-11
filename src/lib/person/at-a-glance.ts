// What a person's page shows at a glance, at the top: their open todos, the newest notes,
// the brief (their sync doc) and when the last note was written. Pure; the page already
// loads everything it reads.

import { isClosedTodo, type TodoStatus } from '$lib/todo/utils';

/** How many of the newest notes the panel shows; the rest are in the right panel's Notes tab. */
export const GLANCE_NOTES = 3;

interface GlanceNote {
  readonly id: string;
  readonly content: string;
  readonly createdAt: Date | string;
  readonly parentId?: string | null;
}

interface GlanceTodo {
  readonly status: TodoStatus;
}

interface GlanceDoc {
  readonly id: string;
  readonly isSync: boolean;
  readonly content: string;
}

export interface Glance<N extends GlanceNote, T extends GlanceTodo, D extends GlanceDoc> {
  readonly openTodos: readonly T[];
  /** The newest notes (not replies), newest first. */
  readonly notes: readonly N[];
  /** Every note that isn't a reply, for "All notes (n)". */
  readonly noteCount: number;
  /** The sync doc, when it has text to show. */
  readonly brief: D | null;
  readonly lastNoteAt: Date | null;
  /** Nothing to show: no open todos, notes or brief. */
  readonly empty: boolean;
}

const time = (d: Date | string): number => (typeof d === 'string' ? new Date(d) : d).getTime();

export const glanceItems = <N extends GlanceNote, T extends GlanceTodo, D extends GlanceDoc>(input: {
  readonly notes: readonly N[];
  readonly todos: readonly T[];
  readonly docs: readonly D[];
}): Glance<N, T, D> => {
  const openTodos = input.todos.filter((t) => !isClosedTodo(t.status));
  const topLevel = input.notes.filter((n) => !n.parentId).sort((a, b) => time(b.createdAt) - time(a.createdAt));
  const sync = input.docs.find((d) => d.isSync) ?? null;
  const brief = sync && sync.content.trim() ? sync : null;
  const newest = topLevel[0];
  return {
    openTodos,
    notes: topLevel.slice(0, GLANCE_NOTES),
    noteCount: topLevel.length,
    brief,
    lastNoteAt: newest ? new Date(time(newest.createdAt)) : null,
    empty: openTodos.length === 0 && topLevel.length === 0 && brief === null
  };
};
