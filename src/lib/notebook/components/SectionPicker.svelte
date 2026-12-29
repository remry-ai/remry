<script lang="ts">
  // The sections a notebook can have on, each with what it adds. People and Groups aren't here:
  // they're always on, since everything else is owned by them.
  import { MODULES } from '$shared/modules/model';
  import { orderSections } from '$shared/modules/sections';
  import { MODULE_IDS, type ModuleId } from '$shared/modules/types';

  interface Props {
    readonly value: readonly ModuleId[];
    readonly onChange: (sections: readonly ModuleId[]) => void;
  }

  const { value, onChange }: Props = $props();

  const toggle = (id: ModuleId, on: boolean) => onChange(orderSections(on ? [...value, id] : value.filter((s) => s !== id)));
</script>

<fieldset>
  <legend class="sr-only">Sections</legend>
  {#each MODULE_IDS as id (id)}
    <label class="section-option">
      <input type="checkbox" name={id} checked={value.includes(id)} onchange={(e) => toggle(id, e.currentTarget.checked)} />
      <span>
        <span class="name">{MODULES[id].name}</span>
        <span class="hint text-sm muted">{MODULES[id].hint}</span>
      </span>
    </label>
  {/each}
  <p class="text-sm muted always">People and Groups are always on.</p>
</fieldset>

<style lang="scss">
  fieldset {
    display: grid;
    gap: var(--sp-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .section-option {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
    cursor: pointer;
    input { flex: none; width: auto; margin-top: 3px; }
  }
  .name { display: block; font-weight: 500; }
  .hint { display: block; }
  .always { margin: 0; }
</style>
