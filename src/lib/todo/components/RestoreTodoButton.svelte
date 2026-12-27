<script lang="ts">
  // Puts a started, done or cancelled todo back to pending, for a checkbox clicked by mistake.
  // Put it in a .row-actions of its own, first in the row's
  // right-hand group, so the dates line up with rows that don't have it; or `pinned`, as the last
  // item of the flex line its title is on.
  import RestoreIcon from '$lib/ui/RestoreIcon.svelte';

  interface Props {
    readonly title: string;
    readonly onclick: () => void;
    /** Always shown at the top right of a row of several lines, level with its title (the home page's panels). */
    readonly pinned?: boolean;
  }

  const { title, onclick, pinned = false }: Props = $props();
</script>

<button type="button" class="btn icon sm" class:pinned aria-label="Restore todo {title} to pending" title="Restore to pending" {onclick}><RestoreIcon /></button>

<style lang="scss">
  // Centred on the title's first line, taking no height of its own. The arrow, not the button's
  // padding around it, ends at the row's right edge: 14px of icon in a --control-h-sm button.
  .pinned {
    --line: calc(var(--fs-md) * 1.5);
    align-self: flex-start;
    flex-shrink: 0;
    margin-top: calc((var(--line) - var(--control-h-sm)) / 2);
    margin-bottom: calc((var(--line) - var(--control-h-sm)) / 2);
    margin-right: calc((14px - var(--control-h-sm)) / 2);
  }
</style>
