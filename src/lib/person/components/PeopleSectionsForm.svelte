<script lang="ts">
  // Saves which sections this notebook's People page shows, and their order (`notebook.setPeopleSections`).
  import { trpc } from '$shared/trpc/client';
  import type { PeopleSection } from '$shared/modules/people-sections';
  import { submit } from '$lib/ui/submit';
  import PeopleSectionsEditor from './PeopleSectionsEditor.svelte';

  interface Props {
    readonly notebookId: string;
    readonly shown: readonly PeopleSection[];
    readonly hidden: readonly PeopleSection[];
    readonly onSuccess: () => void;
    readonly onCancel: () => void;
  }

  const { notebookId, shown, hidden, onSuccess, onCancel }: Props = $props();

  // Follows the notebook until the user changes something.
  let keys = $derived<readonly string[]>(shown.map((s) => s.key));
  let submitting = $state(false);
  let error = $state('');

  const handleSubmit = async () => {
    submitting = true;
    error = '';
    const outcome = await submit(() => trpc().notebook.setPeopleSections.mutate({ id: notebookId, shown: [...keys] }));
    submitting = false;
    if (!outcome.ok) {
      error = outcome.error;
      return;
    }
    onSuccess();
  };
</script>

<form class="form-grid" onsubmit={(e: SubmitEvent) => { e.preventDefault(); handleSubmit(); }}>
  <PeopleSectionsEditor sections={[...shown, ...hidden]} shown={keys} onChange={(next) => { keys = next; }} />
  <p class="text-sm muted note">Hiding a section keeps its groups. To rename a kind or add your own, open <a href="/app/groups/kinds">Group kinds</a>.</p>

  {#if error}<p class="form-error">{error}</p>{/if}

  <div class="form-actions">
    <button type="submit" class="btn primary" disabled={submitting} aria-busy={submitting}>Save</button>
    <button type="button" class="btn ghost" onclick={onCancel}>Cancel</button>
  </div>
</form>

<style lang="scss">
  .note { margin: 0; }
</style>
