<script lang="ts">
  // Import: one picker for a Remry markdown export (.zip), .md files and their images, or (dropped)
  // a folder such as an Obsidian vault. Once picked, `entity.importPreview` says what it is (a Remry
  // export of a project, a set of pages…), then you choose where it goes, the top level or under a
  // page or project (a person, group or goal too when it holds docs), and `entity.import` makes it.
  // Shows what it made and anything it couldn't do. In `ImportPopup` (`?popup=import`), from the
  // notebook menu's "Import…".
  import { onMount } from 'svelte';
  import { trpc } from '$shared/trpc/client';
  import { loadEntityOptions, type EntityOption } from '$shared/trpc/load-entity-options';
  import type { ImportPreview, ImportResult, ImportUnderType } from '$shared/types/import';
  import { ENTITY_SEARCH_SCOPES, parseTypedIdValue, typedIdValue } from '$shared/utils/entity';
  import Field from '$lib/ui/Field.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import EntityRow from '$lib/ui/EntityRow.svelte';
  import SearchPicker from '$lib/ui/SearchPicker.svelte';
  import { submit } from '$lib/ui/submit';
  import { model } from '$lib/stores/notebook-model';
  import { fileToBase64 } from '$lib/common/use-doc-handlers';
  import { MARKDOWN_FILE, describePreview, importPayload, placementNote, underTypesFor, type ImportPayload, type PickedFile } from './import-files';
  import { droppedFiles, pickedFiles } from './dropped-files';

  interface Under {
    readonly type: ImportUnderType;
    readonly id: string;
    readonly label: string;
  }

  interface Props {
    /** Offered first as where it goes (the page or project you're on); you can still change it. */
    readonly suggestedUnder?: { readonly type: ImportUnderType; readonly id: string } | null;
    readonly onDone: () => void;
    readonly onCancel: () => void;
  }

  const { suggestedUnder = null, onDone, onCancel }: Props = $props();

  type Request = { readonly archiveBase64: string } | { readonly files: { path: string; text?: string; dataBase64?: string }[] };

  let picked = $state<readonly PickedFile[]>([]);
  let request = $state<Request | null>(null);
  let preview = $state<ImportPreview | null>(null);
  let reading = $state(false);
  let dragging = $state(false);
  let under = $state<Under | null>(null);
  let choosing = $state(false);
  let overwrite = $state(false);
  let importing = $state(false);
  let error = $state('');
  let result = $state<ImportResult | null>(null);

  // Where it can go: the notebook's pages and projects (and doc holders), loaded once.
  let options = $state<readonly EntityOption[]>([]);
  let optionsLoading = $state(true);
  onMount(async () => {
    try {
      options = await loadEntityOptions(trpc());
    } finally {
      optionsLoading = false;
    }
  });

  const underTypes = $derived(preview ? underTypesFor(preview).filter((t) => $model.shows(t)) : []);
  const underOptions = $derived(options.filter((o) => (underTypes as readonly string[]).includes(o.scope)));
  const underScopes = $derived(ENTITY_SEARCH_SCOPES.filter((s) => (underTypes as readonly string[]).includes(s.id)));
  const note = $derived(preview ? placementNote(preview, under) : null);

  const label = (type: ImportUnderType, id: string): string | null => options.find((o) => o.id === typedIdValue(type, id))?.name ?? null;

  const toRequest = async (payload: ImportPayload): Promise<Request> =>
    payload.kind === 'zip'
      ? { archiveBase64: await fileToBase64(payload.file) }
      : { files: await Promise.all(payload.files.map(async (p) => (MARKDOWN_FILE.test(p.path) ? { path: p.path, text: await p.file.text() } : { path: p.path, dataBase64: await fileToBase64(p.file) }))) };

  const reset = (): void => {
    picked = [];
    request = null;
    preview = null;
    under = null;
    choosing = false;
    overwrite = false;
    error = '';
  };

  const take = async (files: readonly PickedFile[]): Promise<void> => {
    reset();
    if (files.length === 0) return;
    const payload = importPayload(files);
    if (!payload.ok) {
      error = payload.error;
      return;
    }
    picked = files;
    reading = true;
    try {
      const body = await toRequest(payload.value);
      const outcome = await submit(() => trpc().entity.importPreview.mutate(body));
      if (!outcome.ok) {
        error = outcome.error;
        picked = [];
        return;
      }
      request = body;
      preview = outcome.value;
      // The page or project you're on, when the import can go there.
      if (suggestedUnder && underTypesFor(outcome.value).includes(suggestedUnder.type)) {
        const name = label(suggestedUnder.type, suggestedUnder.id);
        if (name) under = { ...suggestedUnder, label: name };
      }
    } finally {
      reading = false;
    }
  };

  const handleDrop = async (e: DragEvent): Promise<void> => {
    e.preventDefault();
    dragging = false;
    if (e.dataTransfer) await take(await droppedFiles(e.dataTransfer));
  };

  const pickUnder = (value: string): void => {
    const parsed = parseTypedIdValue(value, underTypes);
    if (parsed) under = { type: parsed.type, id: parsed.id, label: label(parsed.type, parsed.id) ?? '' };
    choosing = false;
  };

  // The files' names, or the folder's, with how many more.
  const pickedName = $derived.by(() => {
    const folders = new Set(picked.map((p) => p.path.split('/')[0]!));
    const names = folders.size < picked.length && folders.size <= 3 ? [...folders] : picked.map((p) => p.path);
    return names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  });

  const handleImport = async (e: SubmitEvent): Promise<void> => {
    e.preventDefault();
    if (importing || !request) return;
    error = '';
    importing = true;
    try {
      const body = request;
      const outcome = await submit(() => trpc().entity.import.mutate({
        ...body,
        ...(under && { underType: under.type, underId: under.id }),
        existing: overwrite ? 'overwrite' : 'skip'
      }));
      if (outcome.ok) result = outcome.value;
      else error = outcome.error;
    } finally {
      importing = false;
    }
  };

  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const tops = $derived(result ? result.items.filter((i) => i.top) : []);
</script>

{#if result}
  <div class="import-result">
    <p>
      {plural(result.created, 'item')} imported{#if result.updated}, {result.updated} updated{/if}{#if result.skipped}, {result.skipped} already here and left as they were{/if}{#if result.images}, with {plural(result.images, 'image')}{/if}.
    </p>
    {#if tops.length}
      <ul class="list">
        {#each tops as item (item.id)}
          <EntityRow href={item.path} label={item.title} peek={null} onclick={onDone}>
            {#snippet trailing()}<span class="meta">{item.outcome}</span>{/snippet}
          </EntityRow>
        {/each}
      </ul>
    {:else}
      <EmptyState message="Nothing new was made." />
    {/if}
    {#if result.imagesMissing.length}
      <p class="text-sm text-2">
        {plural(result.imagesMissing.length, 'image')} the text shows {result.imagesMissing.length === 1 ? "wasn't" : "weren't"} in the import, and {result.imagesMissing.length === 1 ? 'is' : 'are'} marked "Image lost": {result.imagesMissing.join(', ')}.
      </p>
    {/if}
    {#if result.problems.length}
      <div class="form-error" role="alert">
        <p>{plural(result.problems.length, 'thing')} couldn't be imported:</p>
        <ul>
          {#each result.problems as problem, i (i)}<li><strong>{problem.file}</strong>: {problem.message}</li>{/each}
        </ul>
      </div>
    {/if}
    <div class="form-actions">
      <button type="button" class="btn primary" onclick={onDone}>Done</button>
    </div>
  </div>
{:else}
  <form class="form-grid" onsubmit={handleImport}>
    {#if picked.length === 0}
      <div
        class="drop"
        role="group"
        aria-label="Files to import"
        ondragover={(e) => { e.preventDefault(); dragging = true; }}
        ondragleave={() => { dragging = false; }}
        ondrop={handleDrop}
      >
        <EmptyState boxed message={dragging ? 'Drop to import' : 'A Remry markdown export (.zip), .md files with their images, or a folder of them'}>
          <label class="btn primary sm">
            Choose files…
            <input type="file" multiple hidden accept=".zip,.md,.markdown,image/png,image/jpeg,image/gif,image/webp" onchange={(e) => take(pickedFiles(e.currentTarget.files))} />
          </label>
          <span class="text-sm text-2">or drop them, or a folder, here</span>
        </EmptyState>
      </div>
    {:else}
      <div class="picked">
        <p><strong class="wrap">{pickedName}</strong></p>
        {#if reading}
          <p class="text-sm text-2">Reading…</p>
        {:else if preview}
          <p>{describePreview(preview)}</p>
        {/if}
        <button type="button" class="btn link sm" onclick={reset} disabled={importing}>Choose other files</button>
      </div>

      {#if preview}
        <Field label="Put it" hint={note ?? undefined}>
          {#snippet children({ id })}
            {#if choosing}
              <SearchPicker label="Put it under" options={underOptions} scopes={underScopes} loading={optionsLoading} onPick={pickUnder} onCancel={() => { choosing = false; }} placeholder="Search pages and projects, or / for a type" />
            {:else}
              <div class="under">
                <span class="wrap">{under ? `Under “${under.label}”` : 'At the top level'}</span>
                <button {id} type="button" class="btn ghost sm" aria-label={under ? 'Change where it goes' : 'Put it under a page or project'} onclick={() => { choosing = true; }}>{under ? 'Change' : 'Put it under…'}</button>
                {#if under}<button type="button" class="btn link sm" onclick={() => { under = null; }}>Top level</button>{/if}
              </div>
            {/if}
          {/snippet}
        </Field>
        {#if preview.existing > 0}
          <Field label="Overwrite the {plural(preview.existing, 'item')} already here" hint="Exported from this notebook and still in it. Off: left as they are. On: their title and text are replaced.">
            {#snippet children({ id })}
              <input {id} type="checkbox" bind:checked={overwrite} />
            {/snippet}
          </Field>
        {/if}
      {/if}
    {/if}

    {#if error}<p class="form-error">{error}</p>{/if}

    <div class="form-actions">
      <button type="submit" class="btn primary" disabled={importing || !preview || choosing} aria-busy={importing}>
        {importing ? 'Importing…' : 'Import'}
      </button>
      <button type="button" class="btn ghost" onclick={onCancel}>Cancel</button>
    </div>
  </form>
{/if}

<style lang="scss">
  .picked {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--sp-1);
    p { margin: 0; }
  }
  .under {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  .import-result {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    p { margin: 0; }
    ul { margin: 0; }
  }
</style>
