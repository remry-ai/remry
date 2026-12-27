<script lang="ts">
  // A todo's title in a list row, plain text, with the button that opens its edit popup right after
  // it: always shown, as after an entity's or a doc's title. A click on the text never opens the
  // popup (the home page's Todos panel is the exception, and doesn't use this).
  import EditBoxIcon from '$lib/ui/EditBoxIcon.svelte';

  interface Props {
    readonly title: string;
    readonly onEdit: () => void;
    /** Keeps the title on one line, cut with an ellipsis. Otherwise it wraps. */
    readonly truncate?: boolean;
    /** Complete or cancelled: struck through. */
    readonly closed?: boolean;
  }

  const { title, onEdit, truncate = false, closed = false }: Props = $props();

  // A wrapped title's last word stays on the button's line, so the button never wraps alone. A very
  // long one (a URL) is left free to break instead.
  const MAX_TAIL = 20;
  const lastWord = $derived(title.slice(title.lastIndexOf(' ') + 1));
  const tail = $derived(lastWord.length <= MAX_TAIL ? lastWord : '');
  const head = $derived(title.slice(0, title.length - tail.length));
</script>

{#snippet edit()}
  <button type="button" class="btn icon sm edit" aria-label="Edit todo {title}" title="Edit todo" onclick={onEdit}><EditBoxIcon /></button>
{/snippet}

{#if truncate}
  <span class="grow title one-line" class:closed><span class="truncate text">{title}</span>{@render edit()}</span>
{:else}
  <span class="grow wrap title" class:closed><span class="text">{head}</span><span class="tail"><span class="text">{tail}</span>{@render edit()}</span></span>
{/if}

<style lang="scss">
  .title { text-align: left; font-size: var(--fs-md); }
  .one-line { display: flex; align-items: center; }
  .tail { white-space: nowrap; }
  .closed .text { color: var(--text-3); text-decoration: line-through; }
  // Takes no height of its own, so a row or a line with it is as tall as one without.
  .edit {
    flex-shrink: 0;
    margin-block: calc(var(--control-h-sm) / -2);
    margin-inline-start: var(--sp-1);
    vertical-align: middle;
  }
</style>
