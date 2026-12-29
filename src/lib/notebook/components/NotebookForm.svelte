<script lang="ts">
  // Create a notebook (name and sections; the server makes its id from the name), or rename one, which
  // shows only the name: the id never changes, and sections have their own form (SectionsForm).
  import { trpc } from '$shared/trpc/client';
  import type { NotebookInfo } from '$shared/types/notebook';
  import type { ModuleId } from '$shared/modules/types';
  import { DEFAULT_SECTIONS, SECTION_PRESETS } from '$shared/modules/sections';
  import SectionPicker from './SectionPicker.svelte';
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
  let sections = $state.raw<readonly ModuleId[]>(DEFAULT_SECTIONS);
  // A preset only fills in the checkboxes; changing one leaves it.
  const isPreset = (preset: readonly ModuleId[]): boolean => preset.join() === sections.join();
  let submitting = $state(false);
  let error = $state('');

  const handleSubmit = async () => {
    submitting = true;
    error = '';
    const outcome = initial
      ? await submit(() => trpc().notebook.rename.mutate({ id: initial.id, name: name.trim() }))
      : await submit(() => trpc().notebook.create.mutate({ name: name.trim(), sections: [...sections] }));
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
    <div class="sections">
      <div class="sections-head">
        <span class="label">Sections</span>
        {#each SECTION_PRESETS as preset (preset.id)}
          <button type="button" class="btn sm" aria-pressed={isPreset(preset.sections)} onclick={() => { sections = preset.sections; }}>{preset.name}</button>
        {/each}
      </div>
      <SectionPicker value={sections} onChange={(next) => { sections = next; }} />
    </div>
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
  .sections { display: grid; gap: var(--sp-3); }
  .sections-head { display: flex; align-items: center; gap: var(--sp-2); }
  .label { margin-right: auto; font-size: var(--fs-sm); font-weight: 500; }
  .btn[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
</style>
