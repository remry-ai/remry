<script lang="ts">
  // The top of a person's page: their open todos, the newest notes and the brief, so what
  // you'd read before a 1:1 is on the page and not only in the right panel. The full notes,
  // Done and Chat stay in the panel ("All notes" opens it).
  import TodoWidget from '$lib/todo/components/TodoWidget.svelte';
  import NotesList from '$lib/common/NotesList.svelte';
  import MarkdownRenderer from '$lib/common/MarkdownRenderer.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import { glanceItems } from '$lib/person/at-a-glance';
  import { model } from '$lib/stores/notebook-model';
  import { timeAgo } from '$lib/home/utils';
  import type { TodoStatus } from '$lib/todo/utils';

  interface Note {
    readonly id: string;
    readonly content: string;
    readonly createdAt: Date | string;
    readonly parentId?: string | null;
  }

  interface Todo {
    readonly id: string;
    readonly title: string;
    readonly status: TodoStatus;
    readonly priority: number;
    readonly targetDate: Date | null;
    readonly completedAt: Date | null;
  }

  interface Doc {
    readonly id: string;
    readonly isSync: boolean;
    readonly content: string;
  }

  interface Props {
    readonly notes: readonly Note[];
    readonly todos: readonly Todo[];
    readonly docs: readonly Doc[];
    /** Left out on an archived person: nothing new can be added. */
    readonly canAdd?: boolean;
    readonly onAddNote: () => void;
    readonly onEditNote: (id: string) => void;
    readonly onAddTodo: () => void;
    readonly onEditTodo: (id: string) => void;
    readonly onOpenDoc: (id: string) => void;
    readonly onShowNotes: () => void;
  }

  const { notes, todos, docs, canAdd = true, onAddNote, onEditNote, onAddTodo, onEditTodo, onOpenDoc, onShowNotes }: Props = $props();

  const glance = $derived(glanceItems({ notes, todos, docs }));
</script>

<section class="section glance">
  <div class="section-header">
    <h4>At a glance</h4>
    {#if glance.lastNoteAt}<span class="last muted text-sm">Last note {timeAgo(glance.lastNoteAt)}</span>{/if}
  </div>

  {#if glance.openTodos.length === 0 && glance.notes.length === 0}
    <EmptyState message={$model.shows('TODO') ? 'No open todos or notes yet.' : 'No notes yet.'}>
      {#if canAdd}
        <button type="button" class="btn link sm" onclick={onAddNote}>+ Add note</button>
        {#if $model.shows('TODO')}<button type="button" class="btn link sm" onclick={onAddTodo}>+ Add todo</button>{/if}
      {/if}
    </EmptyState>
  {/if}
  {#if !glance.empty}
    {@const hasTodos = glance.openTodos.length > 0}
    {@const hasNotes = glance.notes.length > 0}
    {#if hasTodos || hasNotes}
    <div class="card compact">
      {#if hasTodos}
        <TodoWidget todos={glance.openTodos} onCreate={canAdd ? onAddTodo : undefined} onEditTodo={onEditTodo} />
      {/if}
      {#if hasNotes}
        <div class="notes" class:divided={hasTodos}>
          <div class="section-header">
            <h4>Latest notes <span class="count">{glance.noteCount}</span></h4>
            {#if canAdd}
              <button type="button" class="btn icon sm" onclick={onAddNote} title="New note" aria-label="New note">+</button>
            {/if}
          </div>
          <NotesList notes={glance.notes} maxHeight={96} plain onEdit={(n) => onEditNote(n.id)} />
          {#if glance.noteCount > glance.notes.length}
            <button type="button" class="btn link sm" onclick={onShowNotes}>All notes ({glance.noteCount}) →</button>
          {/if}
        </div>
      {/if}
      {#if canAdd && !(hasTodos && hasNotes)}
        <div class="add">
          {#if hasTodos}
            <button type="button" class="btn link sm" onclick={onAddNote}>+ Add note</button>
          {:else if $model.shows('TODO')}
            <button type="button" class="btn link sm" onclick={onAddTodo}>+ Add todo</button>
          {/if}
        </div>
      {/if}
    </div>
    {/if}

    {#if glance.brief}
      {@const brief = glance.brief}
      <div class="brief">
        <span class="eyebrow">Brief</span>
        <div class="brief-text"><MarkdownRenderer content={brief.content} zoomable={false} /></div>
        <button type="button" class="btn link sm" onclick={() => onOpenDoc(brief.id)}>Open brief →</button>
      </div>
    {/if}
  {/if}
</section>

<style lang="scss">
  .last { margin-left: auto; }
  // Todos on top, notes under them, in one card.
  .divided {
    border-top: 1px solid var(--border);
    margin-top: var(--sp-3);
    padding-top: var(--sp-3);
  }
  .add { margin-top: var(--sp-2); }
  .brief {
    margin-top: var(--sp-3);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--sp-1);
  }
  // The brief's first lines only; "Open brief" shows the rest.
  .brief-text {
    max-height: calc(var(--fs-text) * var(--lh-text) * 4);
    overflow: hidden;
    mask-image: linear-gradient(to bottom, black 60%, transparent);
    align-self: stretch;
  }
</style>
