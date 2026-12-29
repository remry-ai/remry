<script lang="ts">
  // Which sections the People page shows, and in what order: the shown ones first, each with
  // buttons to move it, then the hidden ones.
  import type { PeopleSection } from '$shared/modules/people-sections';
  import ChevronIcon from '$lib/ui/ChevronIcon.svelte';
  import { moveKey, toggleKey } from '../people-sections-edit';

  interface Props {
    /** Every section there is, shown or not. */
    readonly sections: readonly PeopleSection[];
    /** The shown ones' keys, in order. */
    readonly shown: readonly string[];
    readonly onChange: (shown: readonly string[]) => void;
  }

  const { sections, shown, onChange }: Props = $props();

  const shownRows = $derived(shown.flatMap((key) => sections.find((s) => s.key === key) ?? []));
  const hiddenRows = $derived(sections.filter((s) => !shown.includes(s.key)));
</script>

<fieldset>
  <legend>People sections</legend>
  <ul>
    {#each [...shownRows, ...hiddenRows] as section (section.key)}
      {@const at = shown.indexOf(section.key)}
      <li>
        <label>
          <input type="checkbox" name={section.key} checked={at !== -1} onchange={() => onChange(toggleKey(shown, section.key))} />
          <span class="truncate" class:muted={at === -1}>{section.name}</span>
        </label>
        {#if at !== -1}
          <button type="button" class="btn icon sm up" aria-label="Move {section.name} up" title="Move up" disabled={at === 0} onclick={() => onChange(moveKey(shown, section.key, -1))}><ChevronIcon /></button>
          <button type="button" class="btn icon sm down" aria-label="Move {section.name} down" title="Move down" disabled={at === shown.length - 1} onclick={() => onChange(moveKey(shown, section.key, 1))}><ChevronIcon /></button>
        {/if}
      </li>
    {/each}
  </ul>
</fieldset>

<style lang="scss">
  fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
  legend { margin-bottom: var(--sp-1); padding: 0; font-size: var(--fs-sm); font-weight: 500; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; min-height: 32px; }
  label { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--sp-2); cursor: pointer; }
  input { flex: none; width: auto; }
  .up :global(svg) { transform: rotate(-90deg); }
  .down :global(svg) { transform: rotate(90deg); }
</style>
