<script lang="ts">
  // The way into a todo's edit popup from a list row: its title is plain text, so a click on it
  // never opens the popup (the home page's Todos panel opens it from the title instead, without this). Put it in the row's .row-actions.
  import PencilIcon from '$lib/ui/PencilIcon.svelte';

  interface Props {
    readonly title: string;
    readonly onclick: () => void;
  }

  const { title, onclick }: Props = $props();
</script>

<button type="button" class="btn icon sm" aria-label="Edit todo {title}" title="Edit todo" {onclick}><PencilIcon /></button>
