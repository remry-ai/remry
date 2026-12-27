// Home dashboard: recent updates and the focus graph.

import type { RelatableType, TodoStatus } from './enums';

export const UPDATE_KINDS = [
  'PERSON',
  'GROUP',
  'PROJECT',
  'GOAL',
  'PAGE',
  'DOC',
  'NOTE',
  'TODO'
] as const;

export type UpdateKind = (typeof UPDATE_KINDS)[number];

/** How the home page's Todos panel orders open todos. */
export const HOME_TODO_SORTS = ['status', 'priority', 'created'] as const;

export type HomeTodoSort = (typeof HOME_TODO_SORTS)[number];

/** `?todoSort=` on the home page; anything unknown is the default, status. */
export const parseHomeTodoSort = (value: string | null | undefined): HomeTodoSort =>
  HOME_TODO_SORTS.find((sort) => sort === value) ?? 'status';

/** The cookie that remembers a notebook's home Todos sort, so coming back to Home keeps it. */
export const homeTodoSortCookie = (notebookId: string): string => `wn-todo-sort-${notebookId}`;

/**
 * The home Todos sort to show: the one asked for (`?todoSort=`, which is then remembered), else
 * the one remembered for the notebook, else status. `remember` is set when the choice is new.
 */
export const resolveHomeTodoSort = (
  asked: string | null,
  remembered: string | undefined
): { readonly sort: HomeTodoSort; readonly remember: HomeTodoSort | null } => {
  if (asked === null) return { sort: parseHomeTodoSort(remembered), remember: null };
  const sort = parseHomeTodoSort(asked);
  return { sort, remember: sort === parseHomeTodoSort(remembered) && remembered !== undefined ? null : sort };
};

/** One page of open todos, and how many are open in all. */
export interface HomeTodoPage<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export interface RecentUpdate {
  readonly kind: UpdateKind;
  readonly id: string;
  readonly title: string;
  /** A note's markdown (its start), rendered in the feed in place of the title. */
  readonly content?: string;
  /** A todo's status, so the feed can offer to restore one to pending. */
  readonly todoStatus?: TodoStatus;
  readonly parentLabel: string | null;
  /** The parent's page, when it has one (a todo or note it hangs on has none). */
  readonly parentHref: string | null;
  readonly href: string;
  readonly at: Date;
  readonly isNew: boolean;
}

// The focus graph: one entity in the middle, everything one link away grouped by
// how each link reads from the middle ("Reports to", "Owns"), and a second ring:
// what each of those links to in turn.

/** Types that can sit in the middle of the focus graph. */
export const FOCUS_TYPES = ['PERSON', 'GROUP', 'PROJECT', 'GOAL', 'PAGE'] as const;

export type FocusType = (typeof FOCUS_TYPES)[number];

export interface FocusNode {
  readonly id: string;
  readonly type: RelatableType;
  readonly label: string;
  readonly href: string;
  /** Whether it can be the middle; a doc, note or todo only opens. */
  readonly focusable: boolean;
}

export interface FocusGroup {
  readonly label: string;
  readonly nodes: readonly FocusNode[];
  /** Neighbours left out of this group by the cap. */
  readonly more: number;
}

/** A first-ring node's own neighbours, on the outer ring. */
export interface FocusBranch {
  readonly nodes: readonly FocusNode[];
  /** Left out by the cap. */
  readonly more: number;
}

export interface FocusGraph {
  readonly focus: FocusNode | null;
  readonly groups: readonly FocusGroup[];
  /** Keyed `TYPE:id` of a first-ring node; only nodes with something new to show have one. */
  readonly branches: Readonly<Record<string, FocusBranch>>;
}

export const focusKey = (node: Pick<FocusNode, 'type' | 'id'>): string => `${node.type}:${node.id}`;
