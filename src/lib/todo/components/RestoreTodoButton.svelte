<script lang="ts">
  // Puts a started, done or cancelled todo back to pending, for a checkbox clicked by mistake.
  // Put it in a .row-actions of its own, first in the row's
  // right-hand group, so the dates and pencil line up with rows that don't have it.
  import RestoreIcon from '$lib/ui/RestoreIcon.svelte';

  interface Props {
    readonly title: string;
    readonly onclick: () => void;
  }

  const { title, onclick }: Props = $props();
</script>

<button type="button" class="btn icon sm" aria-label="Restore todo {title} to pending" title="Restore to pending" {onclick}><RestoreIcon /></button>
