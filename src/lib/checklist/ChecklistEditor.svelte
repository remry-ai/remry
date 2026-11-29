<script lang="ts">
  // A checklist's body (bodyType 'checklist'), the same on a wiki page and in a doc: its items,
  // each ticked by clicking it, moved with ↑ and ↓ (as the Docs list's), renamed with the pencil
  // and removed with the trash can; "Add an item" below (a pasted list adds a line each); and
  // "Uncheck all" and "Clear checked", so a grocery list can be used again. Every change saves at once, one save after another, so
  // ticking items in a hurry never loses one.
  import { tick } from 'svelte';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import PencilIcon from '$lib/ui/PencilIcon.svelte';
  import ProgressBar from '$lib/ui/ProgressBar.svelte';
  import { errorMessage } from '$lib/ui/submit';
  import { readChecklistContent, CHECKLIST_LIMITS, type ChecklistItem } from '$shared/utils/checklist';
  import { checklistJson, moveItem, splitNewItems } from './checklist-edit';

  interface Props {
    /** The checklist's JSON. */
    readonly content: string;
    /** False when archived: it shows but doesn't edit. */
    readonly editable: boolean;
    readonly onSave: (content: string) => Promise<void>;
    readonly title: string;
  }

  const { content, editable, onSave, title }: Props = $props();

  interface Row extends ChecklistItem {
    readonly id: number;
  }

  let nextId = 0;
  const toRows = (raw: string): Row[] => readChecklistContent(raw).items.map((item) => ({ ...item, id: nextId++ }));

  // svelte-ignore state_referenced_locally
  let rows = $state.raw<Row[]>(toRows(content));
  let error = $state('');
  let draft = $state('');
  let editingId = $state<number | null>(null);
  let editDraft = $state('');

  // What was saved last, so new content from the page (a reload after Claude wrote to it) shows,
  // while the content this editor just saved doesn't put the rows back.
  // svelte-ignore state_referenced_locally
  let saved = checklistJson(readChecklistContent(content).items);
  let pending = false;
  $effect(() => {
    const incoming = checklistJson(readChecklistContent(content).items);
    if (incoming !== saved && !pending) {
      saved = incoming;
      rows = toRows(content);
    }
  });

  let saving = false;
  const persist = async () => {
    pending = true;
    if (saving) return;
    saving = true;
    while (pending) {
      pending = false;
      const json = checklistJson(rows);
      try {
        await onSave(json);
        saved = json;
        error = '';
      } catch (e: unknown) {
        error = errorMessage(e);
      }
    }
    saving = false;
  };

  const change = (next: Row[]) => {
    rows = next;
    void persist();
  };

  const done = $derived(rows.filter((r) => r.done).length);

  const toggle = (id: number) => change(rows.map((r) => (r.id === id ? { ...r, done: !r.done } : r)));
  const remove = async (id: number) => change(rows.filter((r) => r.id !== id));
  const uncheckAll = () => change(rows.map((r) => ({ ...r, done: false })));
  const clearChecked = async () => change(rows.filter((r) => !r.done));

  const add = () => {
    const items = splitNewItems(draft).map((item) => ({ ...item, text: item.text.slice(0, CHECKLIST_LIMITS.text), id: nextId++ }));
    draft = '';
    if (items.length === 0) return;
    change([...rows, ...items].slice(0, CHECKLIST_LIMITS.items));
  };
  // A pasted list adds a line each, rather than landing on one line in the box.
  const handlePaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!/\r?\n/.test(text.trim())) return;
    e.preventDefault();
    draft = `${draft}${text}`;
    add();
  };

  const startEdit = (row: Row) => {
    editingId = row.id;
    editDraft = row.text;
  };
  const commitEdit = () => {
    const id = editingId;
    editingId = null;
    const text = editDraft.replace(/\s*\r?\n\s*/g, ' ').trim().slice(0, CHECKLIST_LIMITS.text);
    const row = rows.find((r) => r.id === id);
    if (!row || text === row.text) return;
    // Emptied, it goes: a blank item isn't kept.
    change(text ? rows.map((r) => (r.id === id ? { ...r, text } : r)) : rows.filter((r) => r.id !== id));
  };
  const handleEditKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
    else if (e.key === 'Escape') { e.preventDefault(); editingId = null; }
  };
  const focusOnMount = (node: HTMLInputElement) => { node.focus(); node.select(); };

  // ↑ and ↓ move an item one place. The row moves in the list, so the focus goes back to the
  // button pressed, or to the other one when that's now disabled (the item reached an end).
  let listEl = $state<HTMLUListElement>();
  const move = async (id: number, step: -1 | 1) => {
    const from = rows.findIndex((r) => r.id === id);
    const next = moveItem(rows, from, from + step);
    if (next === rows) return;
    change([...next]);
    await tick();
    const button = (dir: string) => listEl?.querySelector<HTMLButtonElement>(`[data-row="${id}"] [data-move="${dir}"]`);
    const pressed = button(step < 0 ? 'up' : 'down');
    (pressed && !pressed.disabled ? pressed : button(step < 0 ? 'down' : 'up'))?.focus();
  };
</script>

<div class="checklist">
  {#if rows.length > 0}
    <ProgressBar value={done / rows.length} tone={done === rows.length ? 'success' : 'accent'} label="{done} of {rows.length} done" />
    <ul class="list" aria-label={title} bind:this={listEl}>
      {#each rows as row, i (row.id)}
        <li class="list-row" data-row={row.id}>
          {#if editingId === row.id}
            <input type="checkbox" class="check" checked={row.done} disabled aria-label={row.text} />
            <input class="grow sm quiet" type="text" bind:value={editDraft} onblur={commitEdit} onkeydown={handleEditKeydown} maxlength={CHECKLIST_LIMITS.text} use:focusOnMount aria-label="Item text" />
          {:else}
            <label class="grow item" class:done={row.done}>
              <input type="checkbox" class="check" checked={row.done} disabled={!editable} onchange={() => toggle(row.id)} />
              <span>{row.text}</span>
            </label>
            {#if editable}
              <!-- Two groups, set apart: moving it, then removing or changing it. -->
              <span class="action-groups">
                {#if rows.length > 1}
                  <span class="row-actions">
                    <button type="button" class="btn icon sm" data-move="up" onclick={() => move(row.id, -1)} disabled={i === 0} title="Move up" aria-label="Move {row.text} up">↑</button>
                    <button type="button" class="btn icon sm" data-move="down" onclick={() => move(row.id, 1)} disabled={i === rows.length - 1} title="Move down" aria-label="Move {row.text} down">↓</button>
                  </span>
                {/if}
                <span class="row-actions">
                  <ConfirmButton label="Remove {row.text}" variant="delete" onConfirm={() => remove(row.id)} />
                  <button type="button" class="btn icon sm" aria-label="Edit {row.text}" title="Edit item" onclick={() => startEdit(row)}><PencilIcon /></button>
                </span>
              </span>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <EmptyState message="Nothing on this list yet." />
  {/if}

  {#if editable}
    <form class="toolbar" onsubmit={(e: SubmitEvent) => { e.preventDefault(); add(); }}>
      <input type="text" class="sm grow quiet" bind:value={draft} onpaste={handlePaste} maxlength={CHECKLIST_LIMITS.text} placeholder="Add an item" aria-label="Add an item to {title}" />
      <button type="submit" class="btn sm" disabled={!draft.trim()}>Add</button>
    </form>
    {#if done > 0}
      <div class="toolbar">
        <button type="button" class="btn ghost sm" onclick={uncheckAll}>Uncheck all</button>
        <ConfirmButton label="Clear checked" confirmLabel="Remove {done} checked item{done === 1 ? '' : 's'}" onConfirm={clearChecked} />
      </div>
    {/if}
  {/if}
  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
</div>

<style lang="scss">
  .checklist {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
  }
  .item {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-width: 0;
    cursor: pointer;
    span { overflow-wrap: anywhere; }
  }
  .item.done span {
    color: var(--text-3);
    text-decoration: line-through;
  }
  .grow { flex: 1; min-width: 0; }
  .action-groups {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
  }
</style>
