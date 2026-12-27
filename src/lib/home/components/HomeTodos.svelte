<script lang="ts">
  import type { TodoSummary } from '$api/attached/todo/operations';
  import type { HomeTodoSort } from '$shared/types/home';
  import StatusDot from '$lib/todo/components/StatusDot.svelte';
  import PriorityBadge from '$lib/todo/components/PriorityBadge.svelte';
  import RestoreTodoButton from '$lib/todo/components/RestoreTodoButton.svelte';
  import { nextStatus, formatTodoDate, type TodoStatus } from '$lib/todo/utils';
  import { openPopup } from '$lib/ui/popup-url';
  import { setTodoStatus } from '$lib/todo/set-status';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import ParamToggle from '$lib/ui/ParamToggle.svelte';
  import Pager from '$lib/ui/Pager.svelte';

  const SORT_OPTIONS = [
    { id: 'status', name: 'Status' },
    { id: 'priority', name: 'Priority' },
    { id: 'created', name: 'Created' }
  ];

  interface Props {
    /** The page shown. */
    readonly todos: readonly TodoSummary[];
    /** Open todos on every page. */
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
    /** The sort in effect, which the server remembers per notebook when the URL doesn't name it. */
    readonly sort: HomeTodoSort;
  }

  const { todos, total, page, pageSize, sort }: Props = $props();

  let statusError = $state('');

  const openEdit = (id: string) => openPopup('todo', { todo: id });

  const handleStatusChange = async (id: string, status: TodoStatus) => {
    statusError = await setTodoStatus(id, status);
  };
</script>

<section class="card panel">
  <header class="section-header">
    <h2>Todos <span class="count">{total}</span></h2>
    <div class="header-actions">
      <div class="sort"><ParamToggle param="todoSort" options={SORT_OPTIONS} defaultValue="status" value={sort} ariaLabel="Sort todos" /></div>
      <a href="/app/todos" class="text-sm">All todos →</a>
    </div>
  </header>

  {#if statusError}<p class="form-error" role="alert">{statusError}</p>{/if}

  {#if todos.length === 0}
    <EmptyState message="Nothing open. Nice." />
  {:else}
    <ul class="list divided">
      {#each todos as todo (todo.id)}
        <li class="list-row todo-row">
          <StatusDot status={todo.status} clickable onclick={() => handleStatusChange(todo.id, nextStatus(todo.status))} />
          <div class="body">
            <button type="button" class="title wrap" onclick={() => openEdit(todo.id)}>
              {todo.title} <PriorityBadge priority={todo.priority} />
            </button>
            <div class="todo-meta">
              {#if todo.entityLabel}<a href={todo.entityPath}>{todo.entityLabel}</a>{/if}
              {#if todo.targetDate}<span>due {formatTodoDate(todo.targetDate)}</span>{/if}
              <span>created {formatTodoDate(todo.createdAt)}</span>
            </div>
          </div>
          {#if todo.status !== 'PENDING'}
            <span class="row-actions"><RestoreTodoButton title={todo.title} onclick={() => handleStatusChange(todo.id, 'PENDING')} /></span>
          {/if}
        </li>
      {/each}
    </ul>
    <Pager param="todoPage" current={page} {total} {pageSize} ariaLabel="Todo pages" />
  {/if}
</section>

<style lang="scss">
  h2 { font-size: var(--fs-base); }
  // The sort toggle sits centred between the title and "All todos".
  .header-actions { flex: 1; display: flex; align-items: center; gap: var(--sp-3); }
  .sort { flex: 1; display: flex; justify-content: center; }
  .todo-row {
    align-items: flex-start;
    padding: var(--sp-2) 0;
    :global(.status-toggle) { margin-top: 1px; }
  }
  .body { min-width: 0; flex: 1; }
  // Only the title's text opens the popup, not the empty space beside it, so a stray click on
  // the row doesn't.
  .title {
    display: inline;
    text-align: left;
    font-size: var(--fs-md);
    cursor: pointer;
    &:hover { color: var(--accent); }
  }
  // Its parts wrap onto another line rather than overflow, each kept whole (a date doesn't break).
  // Not `.meta`, which a list row keeps on one line (_layout.scss).
  .todo-meta {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--sp-2);
    font-size: var(--fs-sm);
    color: var(--text-3);
    > * { white-space: nowrap; }
    > a { white-space: normal; overflow-wrap: anywhere; }
    a { color: inherit; }
    a:hover { color: var(--text); }
  }
</style>
