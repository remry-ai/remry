<script lang="ts">
  // Turns a notebook's Projects and Goals pages on and off (`notebook.setPages`).
  import { trpc } from '$shared/trpc/client';
  import type { PageId } from '$shared/modules/types';
  import type { NotebookInfo } from '$shared/types/notebook';
  import { submit } from '$lib/ui/submit';
  import PagePicker from './PagePicker.svelte';

  interface Props {
    readonly notebook: Pick<NotebookInfo, 'id' | 'pages'>;
    readonly onSuccess: () => void;
    readonly onCancel: () => void;
  }

  const { notebook, onSuccess, onCancel }: Props = $props();

  // Follows the notebook until the user changes something.
  let pages = $derived<readonly PageId[]>(notebook.pages);
  let submitting = $state(false);
  let error = $state('');

  const handleSubmit = async () => {
    submitting = true;
    error = '';
    const outcome = await submit(() => trpc().notebook.setPages.mutate({ id: notebook.id, pages: [...pages] }));
    submitting = false;
    if (!outcome.ok) {
      error = outcome.error;
      return;
    }
    onSuccess();
  };
</script>

<form class="form-grid" onsubmit={(e: SubmitEvent) => { e.preventDefault(); handleSubmit(); }}>
  <PagePicker value={pages} onChange={(next) => { pages = next; }} />
  <p class="text-sm muted note">A page you turn off is hidden here and from Claude. What's on it is kept.</p>

  {#if error}<p class="form-error">{error}</p>{/if}

  <div class="form-actions">
    <button type="submit" class="btn primary" disabled={submitting} aria-busy={submitting}>Save</button>
    <button type="button" class="btn ghost" onclick={onCancel}>Cancel</button>
  </div>
</form>

<style lang="scss">
  .note { margin: 0; }
</style>
