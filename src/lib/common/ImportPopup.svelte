<script lang="ts">
  // Global popup, `?popup=import`, from the notebook menu's "Import…": `ImportForm` in the open
  // notebook. On a wiki page or project it offers that page or project as where the import goes.
  import { page } from '$app/state';
  import Popup from '$lib/common/Popup.svelte';
  import { closePopup } from '$lib/ui/popup-url';
  import { parseEntityPath } from '$shared/utils/entity';
  import ImportForm from './ImportForm.svelte';

  export const IMPORT_POPUP = 'import';

  const here = $derived.by(() => {
    const ref = parseEntityPath(page.url.pathname);
    return ref && (ref.entityType === 'PAGE' || ref.entityType === 'PROJECT') ? { type: ref.entityType, id: ref.entityId } : null;
  });
</script>

<Popup id="import" title="Import">
  <ImportForm suggestedUnder={here} onDone={() => closePopup({ invalidate: true })} onCancel={() => closePopup()} />
</Popup>
