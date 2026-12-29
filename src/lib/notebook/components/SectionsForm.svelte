<script lang="ts">
  // Turns a notebook's sections on and off (`notebook.setSections`).
  import { trpc } from '$shared/trpc/client';
  import type { ModuleId } from '$shared/modules/types';
  import type { NotebookInfo } from '$shared/types/notebook';
  import { submit } from '$lib/ui/submit';
  import SectionPicker from './SectionPicker.svelte';

  interface Props {
    readonly notebook: Pick<NotebookInfo, 'id' | 'sections'>;
    readonly onSuccess: () => void;
    readonly onCancel: () => void;
  }

  const { notebook, onSuccess, onCancel }: Props = $props();

  // Follows the notebook until the user changes something.
  let sections = $derived<readonly ModuleId[]>(notebook.sections);
  let submitting = $state(false);
  let error = $state('');

  const handleSubmit = async () => {
    submitting = true;
    error = '';
    const outcome = await submit(() => trpc().notebook.setSections.mutate({ id: notebook.id, sections: [...sections] }));
    submitting = false;
    if (!outcome.ok) {
      error = outcome.error;
      return;
    }
    onSuccess();
  };
</script>

<form class="form-grid" onsubmit={(e: SubmitEvent) => { e.preventDefault(); handleSubmit(); }}>
  <p class="text-sm muted intro">Turning a section off hides it here and from Claude. What's in it is kept, and comes back when you turn it on again.</p>
  <SectionPicker value={sections} onChange={(next) => { sections = next; }} />

  {#if error}<p class="form-error">{error}</p>{/if}

  <div class="form-actions">
    <button type="submit" class="btn primary" disabled={submitting} aria-busy={submitting}>Save</button>
    <button type="button" class="btn ghost" onclick={onCancel}>Cancel</button>
  </div>
</form>

<style lang="scss">
  .intro { margin: 0; }
</style>
