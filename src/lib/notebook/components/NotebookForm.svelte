<script lang="ts">
  // Create a notebook (name, pages and People sections; the server makes its id from the name), or rename one, which
  // shows only the name: the id never changes, and the rest has its own forms (PagesForm, and Edit sections on People).
  import { trpc } from '$shared/trpc/client';
  import type { NotebookInfo } from '$shared/types/notebook';
  import type { PageId } from '$shared/modules/types';
  import { PREDEFINED_KINDS } from '$shared/modules/model';
  import { resolvePeopleSections } from '$shared/modules/people-sections';
  import { DEFAULT_PRESET, SETUP_PRESETS, type SetupPreset } from '$shared/modules/setup';
  import PeopleSectionsEditor from '$lib/person/components/PeopleSectionsEditor.svelte';
  import PagePicker from './PagePicker.svelte';
  import Field from '$lib/ui/Field.svelte';
  import { submit } from '$lib/ui/submit';

  interface Props {
    /** The notebook to rename. Without it, the form creates one. */
    readonly initial?: Pick<NotebookInfo, 'id' | 'name'>;
    readonly onSuccess: (notebook: NotebookInfo) => void;
    readonly onCancel?: () => void;
  }

  const { initial, onSuccess, onCancel }: Props = $props();

  // Follows `initial` (another notebook to rename) until the user types.
  let name = $derived(initial?.name ?? '');
  let pages = $state.raw<readonly PageId[]>(DEFAULT_PRESET.pages);
  let people = $state.raw<readonly string[]>(DEFAULT_PRESET.people);
  // A preset only fills these in; changing one leaves it.
  const isPicked = (preset: SetupPreset): boolean => preset.pages.join() === pages.join() && preset.people.join() === people.join();
  const pick = (preset: SetupPreset) => { pages = preset.pages; people = preset.people; };
  // A new notebook has no kinds yet, so every section but the org chart is a predefined one.
  const everySection = resolvePeopleSections({ shown: [], hidden: [] }, [], PREDEFINED_KINDS).hidden;
  let submitting = $state(false);
  let error = $state('');

  const handleSubmit = async () => {
    submitting = true;
    error = '';
    const outcome = initial
      ? await submit(() => trpc().notebook.rename.mutate({ id: initial.id, name: name.trim() }))
      : await submit(() => trpc().notebook.create.mutate({ name: name.trim(), pages: [...pages], people: [...people] }));
    submitting = false;
    if (!outcome.ok) {
      error = outcome.error;
      return;
    }
    onSuccess(outcome.value);
  };
</script>

<form class="form-grid" onsubmit={(e: SubmitEvent) => { e.preventDefault(); handleSubmit(); }}>
  <Field label="Name">
    {#snippet children({ id: fieldId })}
      <input id={fieldId} type="text" bind:value={name} required maxlength="100" placeholder="Work, or a side project" />
    {/snippet}
  </Field>
  {#if !initial}
    <div class="presets">
      <span class="label">Start with</span>
      {#each SETUP_PRESETS as preset (preset.id)}
        <button type="button" class="btn sm" aria-pressed={isPicked(preset)} onclick={() => pick(preset)}>{preset.name}</button>
      {/each}
    </div>
    <PagePicker value={pages} onChange={(next) => { pages = next; }} />
    <PeopleSectionsEditor sections={everySection} shown={people} onChange={(next) => { people = next; }} />
  {/if}

  {#if error}<p class="form-error">{error}</p>{/if}

  <div class="form-actions">
    <button type="submit" class="btn primary" disabled={submitting || !name.trim()} aria-busy={submitting}>
      {initial ? 'Save' : 'Create notebook'}
    </button>
    {#if onCancel}
      <button type="button" class="btn ghost" onclick={onCancel}>Cancel</button>
    {/if}
  </div>
</form>

<style lang="scss">
  .presets { display: flex; align-items: center; gap: var(--sp-2); }
  .label { margin-right: auto; font-size: var(--fs-sm); font-weight: 500; }
  .btn[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
</style>
