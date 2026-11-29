<script lang="ts">
  // A spreadsheet's, drawing's or checklist's body, the same on a wiki page and in a doc: the
  // grid, saving itself (SheetEditor), the checklist, saving each change (ChecklistEditor), or the drawing's picture (DrawingImage), which zooms it, with a pencil
  // that opens the full-screen editor (DrawingEditor, loaded only then). An empty drawing can also start from an
  // excalidraw.com share link. The holder's header opens the editor through `drawingOpen`.
  import SheetEditor from '$lib/page/components/SheetEditor.svelte';
  import DrawingImage from '$lib/drawing/DrawingImage.svelte';
  import ChecklistEditor from '$lib/checklist/ChecklistEditor.svelte';
  import type { StructuredBody } from '$shared/types/body-types';
  import type { SheetControl } from './sheet-control.svelte';

  interface Props {
    readonly bodyType: StructuredBody;
    readonly content: string;
    readonly title: string;
    /** False when archived: it shows but doesn't edit. */
    readonly editable: boolean;
    readonly onSave: (content: string) => Promise<void>;
    /** Uploads an encrypted copy to excalidraw.com and returns its link (drawing.shareLink). */
    readonly onShare?: () => Promise<string>;
    /** Fills an empty drawing from an excalidraw.com share link (drawing.importLink). */
    readonly onImportLink?: (url: string) => Promise<void>;
    /** After the drawing editor closes: reload, so the picture shows what was drawn. */
    readonly onDrawingClosed?: () => Promise<void>;
    /** Whether the drawing editor is open; the holder's pencil sets it. */
    drawingOpen?: boolean;
    /** A spreadsheet's save state, Save and Full screen, for the holder's bar (SheetActions). */
    readonly sheetControl?: SheetControl;
  }

  // eslint-disable-next-line prefer-const -- drawingOpen is $bindable, so it must be let
  let { bodyType, content, title, editable, onSave, onShare, onImportLink, onDrawingClosed, drawingOpen = $bindable(false), sheetControl }: Props = $props();

  const closeDrawing = async () => {
    drawingOpen = false;
    await onDrawingClosed?.();
  };
</script>

{#if bodyType === 'sheet'}
  <SheetEditor {content} {editable} {onSave} {title} control={sheetControl} />
{:else if bodyType === 'checklist'}
  <ChecklistEditor {content} {editable} {onSave} {title} />
{:else}
  <DrawingImage {content} {title} readOnly={!editable} onOpen={() => { drawingOpen = true; }} onImportLink={editable ? onImportLink : undefined} />
  {#if drawingOpen}
    <!-- Loaded when opened, so other pages never load the editor or its styles. -->
    {#await import('$lib/drawing/DrawingEditor.svelte') then { default: DrawingEditor }}
      <DrawingEditor {content} {editable} {onSave} {title} {onShare} onClose={closeDrawing} />
    {/await}
  {/if}
{/if}
