<script lang="ts">
  // A checklist's body (bodyType 'checklist'), the same on a wiki page and in a doc: its items,
  // each ticked by clicking it, moved with ↑ and ↓ (as the Docs list's), renamed with the pencil
  // and removed with the trash can; "Add an item" below (a pasted list adds a line each); and
  // "Uncheck all" and "Clear checked", so a grocery list can be used again. An item can link to a
  // person, group, project, goal or wiki page (it's then an EntityRow, its text a link with the
  // peek beside it) or to a web page (a link that opens in the browser, the external-link icon
  // where a Remry item's peek is).
  // "Add a link", or the pencil's "Link…", picks one with a SearchPicker or takes an address. Every
  // change saves at once, one save after another, so ticking items in a hurry never loses one.
  import { tick } from 'svelte';
  import EntityRow from '$lib/ui/EntityRow.svelte';
  import SearchPicker from '$lib/ui/SearchPicker.svelte';
  import { model } from '$lib/stores/notebook-model';
  import { trpc } from '$shared/trpc/client';
  import { loadEntityOptions, type EntityOption } from '$shared/trpc/load-entity-options';
  import { RELATABLE_TYPES } from '$shared/types/enums';
  import { ENTITY_SEARCH_SCOPES, entityPath, parseTypedIdValue } from '$shared/utils/entity';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import PencilIcon from '$lib/ui/PencilIcon.svelte';
  import ExternalLinkIcon from '$lib/ui/ExternalLinkIcon.svelte';
  import ProgressBar from '$lib/ui/ProgressBar.svelte';
  import { errorMessage } from '$lib/ui/submit';
  import { isRemryHref, readChecklistContent, webHref, webLabel, CHECKLIST_LIMITS, type ChecklistItem } from '$shared/utils/checklist';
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
  // On a phone the rows show only their checkbox and text; Edit shows their move, delete and rename
  // buttons (.list.edit-on-phone). Wider screens show them on hover whatever this is.
  let arranging = $state(false);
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
    const button = (dir: string) => listEl?.querySelector<HTMLButtonElement>(`[data-item="${id}"][data-move="${dir}"]`);
    const pressed = button(step < 0 ? 'up' : 'down');
    (pressed && !pressed.disabled ? pressed : button(step < 0 ? 'down' : 'up'))?.focus();
  };

  // Linking: a SearchPicker over the notebook's people, groups, projects, goals and pages, loaded
  // the first time it opens. In a row it links that item; under the list it adds a linked one.
  let picking = $state<{ readonly rowId: number | null } | null>(null);
  let options = $state<readonly EntityOption[]>([]);
  let optionsLoading = $state(false);
  let optionsLoaded = false;
  const shown = $derived(options.filter((o) => $model.shows(o.scope)));
  const scopes = $derived(ENTITY_SEARCH_SCOPES.filter((scope) => $model.shows(scope.id)));

  const openPicker = async (rowId: number | null) => {
    picking = { rowId };
    if (optionsLoaded) return;
    optionsLoading = true;
    try {
      options = await loadEntityOptions(trpc());
      optionsLoaded = true;
    } catch (e: unknown) {
      error = errorMessage(e);
    } finally {
      optionsLoading = false;
    }
  };

  // Or a web page's address, typed or pasted under the picker.
  let webDraft = $state('');
  let webError = $state('');
  const closePicker = () => {
    picking = null;
    webDraft = '';
    webError = '';
  };

  // Links the row being linked, or adds an item: named by what's typed in "Add an item" when
  // there's something there, else by what was picked.
  const applyLink = (target: { readonly rowId: number | null }, href: string, name: string) => {
    if (target.rowId !== null) {
      change(rows.map((r) => (r.id === target.rowId ? { ...r, href } : r)));
      return;
    }
    const text = (draft.trim() || name).slice(0, CHECKLIST_LIMITS.text);
    draft = '';
    if (text) change([...rows, { text, done: false, href, id: nextId++ }].slice(0, CHECKLIST_LIMITS.items));
  };

  const pickLink = (value: string) => {
    const target = picking;
    const parsed = parseTypedIdValue(value, RELATABLE_TYPES);
    closePicker();
    if (target && parsed) applyLink(target, entityPath(parsed.type, parsed.id), options.find((o) => o.id === value)?.name ?? '');
  };

  const pickWeb = () => {
    const target = picking;
    const href = webHref(webDraft);
    if (!href) {
      webError = 'Paste a web address that starts with https:// or http://.';
      return;
    }
    closePicker();
    if (target) applyLink(target, href, webLabel(href));
  };

  // From the pencil's text box: its buttons keep the box from losing focus first (which would
  // close it under the click), then save the text as leaving it would.
  const keepFocus = (e: MouseEvent) => e.preventDefault();
  const linkFromEdit = (id: number) => {
    commitEdit();
    void openPicker(id);
  };
  const unlinkFromEdit = (id: number) => {
    commitEdit();
    change(rows.map((r) => (r.id === id ? { text: r.text, done: r.done, id: r.id } : r)));
  };
</script>

{#snippet box(row: Row)}
  <input type="checkbox" class="check" checked={row.done} disabled={!editable} onchange={() => toggle(row.id)} aria-label={row.href ? `Done: ${row.text}` : undefined} />
{/snippet}

{#snippet rowActions(row: Row, i: number)}
  <!-- Two groups, set apart: moving it, then removing or changing it. -->
  <span class="row-action-groups">
    {#if rows.length > 1}
      <span class="row-actions">
        <button type="button" class="btn icon sm" data-item={row.id} data-move="up" onclick={() => move(row.id, -1)} disabled={i === 0} title="Move up" aria-label="Move {row.text} up">↑</button>
        <button type="button" class="btn icon sm" data-item={row.id} data-move="down" onclick={() => move(row.id, 1)} disabled={i === rows.length - 1} title="Move down" aria-label="Move {row.text} down">↓</button>
      </span>
    {/if}
    <span class="row-actions">
      <ConfirmButton label="Remove {row.text}" variant="delete" onConfirm={() => remove(row.id)} />
      <button type="button" class="btn icon sm" aria-label="Edit {row.text}" title="Edit item" onclick={() => startEdit(row)}><PencilIcon /></button>
    </span>
  </span>
{/snippet}

{#snippet picker(label: string)}
  <div class="link-panel">
    <SearchPicker {label} options={shown} {scopes} loading={optionsLoading} onPick={pickLink} onCancel={closePicker} placeholder="Find a person, project or page…" />
    <form class="toolbar" onsubmit={(e: SubmitEvent) => { e.preventDefault(); pickWeb(); }}>
      <input type="text" inputmode="url" class="sm grow quiet" bind:value={webDraft} placeholder="or a web address, https://…" aria-label="Web address" />
      <button type="submit" class="btn sm" disabled={!webDraft.trim()}>Link</button>
      <button type="button" class="btn ghost sm" onclick={closePicker}>Cancel</button>
    </form>
    {#if webError}<p class="inline-error" role="alert">{webError}</p>{/if}
  </div>
{/snippet}

<div class="checklist">
  {#if rows.length > 0}
    <div class="progress-row">
      <span class="grow"><ProgressBar value={done / rows.length} tone={done === rows.length ? 'success' : 'accent'} label="{done} of {rows.length} done" /></span>
      {#if editable}
        <button type="button" class="btn ghost sm phone-only" aria-pressed={arranging} onclick={() => { arranging = !arranging; }}>{arranging ? 'Done' : 'Edit'}</button>
      {/if}
    </div>
    <ul class="list edit-on-phone" class:editing={arranging} aria-label={title} bind:this={listEl}>
      {#each rows as row, i (row.id)}
        {#if picking?.rowId === row.id}
          <li class="list-row picking">{@render picker(`Link “${row.text}” to`)}</li>
        {:else if editingId === row.id}
          <li class="list-row">
            <input type="checkbox" class="check" checked={row.done} disabled aria-label={row.text} />
            <input class="grow sm quiet" type="text" bind:value={editDraft} onblur={commitEdit} onkeydown={handleEditKeydown} maxlength={CHECKLIST_LIMITS.text} use:focusOnMount aria-label="Item text" />
            <button type="button" class="btn ghost sm" onmousedown={keepFocus} onclick={() => linkFromEdit(row.id)}>{row.href ? 'Change link' : 'Link…'}</button>
            {#if row.href}<button type="button" class="btn ghost sm" onmousedown={keepFocus} onclick={() => unlinkFromEdit(row.id)}>Unlink</button>{/if}
          </li>
        {:else if row.href && isRemryHref(row.href)}
          <EntityRow href={row.href} label={row.text} wrap linkClass={row.done ? 'item-link item-done' : 'item-link'}>
            {#snippet lead()}{@render box(row)}{/snippet}
            {#snippet actions()}{#if editable}{@render rowActions(row, i)}{/if}{/snippet}
          </EntityRow>
        {:else if row.href}
          <!-- A web page: the link, opening in the browser, and the external-link icon where a Remry item's peek is (as EntityRow lays it out). -->
          <li class="list-row">
            {@render box(row)}
            <span class="grow web-item">
              <a class="item-link" class:item-done={row.done} href={row.href} target="_blank" rel="noopener noreferrer" title={row.href}>{row.text}</a>
              <span class="row-actions"><a class="btn icon sm" href={row.href} target="_blank" rel="noopener noreferrer" aria-label="Open {row.text} in the browser" title={row.href}><ExternalLinkIcon /></a></span>
            </span>
            {#if editable}{@render rowActions(row, i)}{/if}
          </li>
        {:else}
          <li class="list-row">
            <label class="grow item" class:done={row.done}>
              {@render box(row)}
              <span>{row.text}</span>
            </label>
            {#if editable}{@render rowActions(row, i)}{/if}
          </li>
        {/if}
      {/each}
    </ul>
  {:else}
    <EmptyState message="Nothing on this list yet." />
  {/if}

  {#if editable}
    {#if picking?.rowId === null}
      {@render picker(draft.trim() ? `Link “${draft.trim()}” to` : 'Add a link to')}
    {:else}
      <form class="toolbar" onsubmit={(e: SubmitEvent) => { e.preventDefault(); add(); }}>
        <input type="text" class="sm grow quiet" bind:value={draft} onpaste={handlePaste} maxlength={CHECKLIST_LIMITS.text} placeholder="Add an item" aria-label="Add an item to {title}" />
        <button type="submit" class="btn sm" disabled={!draft.trim()}>Add</button>
        <button type="button" class="btn ghost sm" title="Add an item that links to a person, group, project, goal, page or web page (named by what's typed here, if anything)" onclick={() => openPicker(null)}>Add a link</button>
      </form>
    {/if}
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
  .progress-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
  }
  // A linked item is EntityRow's title link, told apart from a plain item by a faint dotted
  // underline; ticked, it reads as a ticked item does.
  .checklist :global(a.item-link) {
    text-decoration: underline dotted var(--border-strong);
    text-underline-offset: 3px;
    &:hover { text-decoration-color: var(--text-3); }
  }
  .checklist :global(a.item-done) {
    color: var(--text-3);
    text-decoration: line-through;
  }
  // The picker in a row takes the row's width, its results below it, then the address box.
  .picking { display: block; padding: var(--sp-1) 0; }
  .link-panel {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }
  // As EntityRow's title line: the title takes only its width, so the icon sits right after it.
  .web-item {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    .item-link { min-width: 0; overflow-wrap: anywhere; }
    .row-actions { flex-shrink: 0; }
  }
</style>
