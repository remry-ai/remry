import type { PageServerLoad } from './$types';
import { trpc } from '$shared/trpc/client';
import { FOCUS_TYPES, homeTodoSortCookie, resolveHomeTodoSort } from '$shared/types/home';
import { parseTypedIdValue } from '$shared/utils/entity';
import { notebookModel } from '$shared/modules/model';
import { upcomingBirthdays } from '$shared/utils/birthday';
import { clampPage, parsePageParam } from '$lib/ui/pager';

/** Open todos per page of the home Todos panel. */
const TODO_PAGE_SIZE = 15;

export const load: PageServerLoad = async ({ fetch, url, locals, cookies }) => {
  const client = trpc(fetch);
  const focus = parseTypedIdValue(url.searchParams.get('focus') ?? '', FOCUS_TYPES);
  const model = notebookModel(locals.notebook.sections);
  const showBirthdays = model.homeWidgets.includes('birthdays');
  const showTodos = model.shows('TODO');
  // The Todos sort picked last in this notebook is kept in a cookie, so coming back to Home keeps it.
  const sortCookie = homeTodoSortCookie(locals.notebook.id);
  const { sort: todoSort, remember } = resolveHomeTodoSort(url.searchParams.get('todoSort'), cookies.get(sortCookie));
  if (remember) cookies.set(sortCookie, remember, { path: '/', httpOnly: true, sameSite: 'strict', maxAge: 60 * 60 * 24 * 365 });
  const todoPageQuery = (page: number) =>
    client.home.todos.query({ limit: TODO_PAGE_SIZE, offset: (page - 1) * TODO_PAGE_SIZE, sort: todoSort });
  const requestedPage = parsePageParam(url.searchParams.get('todoPage'));
  const [firstTry, updates, graph, persons] = await Promise.all([
    showTodos ? todoPageQuery(requestedPage) : null,
    client.home.updates.query({ limit: 12 }),
    client.home.graph.query(focus ? { focusType: focus.type, focusId: focus.id } : {}),
    showBirthdays ? client.person.list.query({}) : Promise.resolve(null)
  ]);
  // A page past the end (todos were closed since) shows the last page instead.
  const todoPage = firstTry?.ok ? clampPage(requestedPage, firstTry.value.total, TODO_PAGE_SIZE) : 1;
  const todos = todoPage === requestedPage ? firstTry : await todoPageQuery(todoPage);
  const birthdays = persons?.ok
    ? upcomingBirthdays(persons.value.map((p) => ({ id: p.id, name: p.name, birthday: p.extensions.personal?.birthday ?? null })), new Date()).map((b) => ({
      id: b.item.id,
      name: b.item.name,
      birthday: b.item.birthday ?? '',
      inDays: b.inDays,
      turns: b.turns
    }))
    : null;
  return {
    // Null when the notebook has todos off.
    todos: showTodos ? (todos?.ok ? todos.value : { items: [], total: 0 }) : null,
    todoSort,
    todoPage,
    todoPageSize: TODO_PAGE_SIZE,
    updates: updates.ok ? updates.value : [],
    graph: graph.ok ? graph.value : { focus: null, groups: [], branches: {} },
    birthdays
  };
};
