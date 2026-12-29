<script lang="ts">
  // Checkboxes for the pages a notebook can turn off: Projects and Goals.
  import { PAGES } from '$shared/modules/pages';
  import { orderPages } from '$shared/modules/setup';
  import { PAGE_IDS, type PageId } from '$shared/modules/types';

  interface Props {
    readonly value: readonly PageId[];
    readonly onChange: (pages: readonly PageId[]) => void;
  }

  const { value, onChange }: Props = $props();

  const toggle = (id: PageId, on: boolean) => onChange(orderPages(on ? [...value, id] : value.filter((p) => p !== id)));
</script>

<fieldset>
  <legend>Pages</legend>
  {#each PAGE_IDS as id (id)}
    <label title={PAGES[id].hint}>
      <input type="checkbox" name={id} checked={value.includes(id)} onchange={(e) => toggle(id, e.currentTarget.checked)} />
      {PAGES[id].name}
    </label>
  {/each}
</fieldset>

<style lang="scss">
  fieldset { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); margin: 0; padding: 0; border: 0; }
  legend { margin-bottom: var(--sp-2); padding: 0; font-size: var(--fs-sm); font-weight: 500; }
  label { display: inline-flex; align-items: center; gap: var(--sp-2); cursor: pointer; }
  input { width: auto; }
</style>
