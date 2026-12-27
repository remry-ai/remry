<script lang="ts">
  // Puts a started, done or cancelled todo back to pending, for a checkbox clicked by mistake.
  // Put it in the row's .row-actions, before EditTodoButton.
  import RestoreIcon from '$lib/ui/RestoreIcon.svelte';

  interface Props {
    readonly title: string;
    readonly onclick: () => void;
  }

  const { title, onclick }: Props = $props();
</script>

<button type="button" class="btn icon sm" aria-label="Restore todo {title} to pending" title="Restore to pending" {onclick}><RestoreIcon /></button>
