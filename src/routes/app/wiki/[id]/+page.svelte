<script lang="ts">
  import Popup from '$lib/common/Popup.svelte';
  import ImportForm from '$lib/common/ImportForm.svelte';
  import { openPopup, closePopup } from '$lib/ui/popup-url';
  import ProIcon from '$lib/ui/ProIcon.svelte';
  import { assistantName } from '$lib/stores/assistant';
  import EntityRow from '$lib/ui/EntityRow.svelte';
  import Menu from '$lib/ui/Menu.svelte';
  import type { PageData } from './$types';
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { hasPro } from '$lib/license/pro';
  import { drawingMenuMarks, type DrawingAllowanceView } from '$lib/license/drawings';
  import { trpc } from '$shared/trpc/client';
  import EntityDetailPage from '$lib/common/EntityDetailPage.svelte';
  import DocEditor from '$lib/common/DocEditor.svelte';
  import MarkdownRenderer from '$lib/common/MarkdownRenderer.svelte';
  import PageForm from '$lib/page/components/PageForm.svelte';
  import BodyView from '$lib/doc/BodyView.svelte';
  import SheetActions from '$lib/doc/SheetActions.svelte';
  import { SheetControl } from '$lib/doc/sheet-control.svelte';
  import { BODY_LABELS, BODY_TYPES, isStructuredBody, type StructuredBody } from '$shared/types/body-types';
  import InlinePicker from '$lib/ui/InlinePicker.svelte';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import PencilIcon from '$lib/ui/PencilIcon.svelte';
  import SyncSection from '$lib/link/components/SyncSection.svelte';
  import { syncNowAndWait } from '$lib/link/sync-now';
  import SourceLinks from '$lib/link/components/SourceLinks.svelte';
  import { errorMessage, submit, submitOrThrow } from '$lib/ui/submit';
  import { ancestorsOf, flattenTree, leavesFirst, subtreeOf, wouldCreateCycle } from '$shared/utils/hierarchy';
  import TreeLead from '$lib/ui/TreeLead.svelte';
  import { loadCollapsed, saveCollapsed, toggleId } from '$lib/page/tree-state';
  import { onMount } from 'svelte';
  import { wikiPrintUrl } from '$lib/doc/print-options';
  import { fileToBase64 } from '$lib/common/use-doc-handlers';
  import { fileUrl } from '$shared/utils/files';
  import { convertFileLinkAndWait, newestFileLink, transcribeInBackground, uploadFileLink } from '$lib/link/file-links';
  import type { EditorImageType } from '$api/_images';
  import type { PageDetail, PageSummary } from '$shared/types/pages';

  const { data } = $props<{ data: PageData }>();
  const wikiPage = $derived(data.page as PageDetail);
  const docs = $derived(data.docs);
  const notes = $derived(data.notes);
  const todos = $derived(data.todos);
  const relations = $derived(data.relations);
  const allPages = $derived(data.allPages as readonly PageSummary[]);

  // Any page except this one and its sub-pages can be its parent.
  const parentOptions = $derived.by(() => {
    const parents = new Map(allPages.map((p): [string, string | null] => [p.id, p.parentId]));
    return allPages
      .filter((p) => !p.archivedAt)
      .filter((p) => !wouldCreateCycle((id) => parents.get(id), wikiPage.id, p.id))
      .map((p) => ({ id: p.id, name: p.title }));
  });

  // Every parent up to the top of the wiki, for the breadcrumb.
  const breadcrumbTrail = $derived(
    ancestorsOf(allPages, wikiPage.id, (p) => p.parentId).map((p) => ({ label: p.title, href: `/app/wiki/${p.id}` })),
  );

  // Sub-pages as a tree, like the wiki's: every level below this page, pages without sub-pages
  // first. Collapsed branches are the wiki's own, remembered per notebook in this browser, so
  // closing one here closes it there too. Read after mounting, so both renders agree.
  let collapsed = $state.raw<ReadonlySet<string>>(new Set());
  onMount(() => {
    collapsed = loadCollapsed(data.notebook.id);
  });
  const toggleSubPage = (id: string) => {
    collapsed = toggleId(collapsed, id);
    saveCollapsed(data.notebook.id, collapsed);
  };
  const subPageRows = $derived(
    flattenTree(
      leavesFirst(subtreeOf(allPages.filter((p) => !p.archivedAt), wikiPage.id, (p) => p.parentId)),
      (node) => collapsed.has(node.item.id),
    ),
  );

  // Held as the page being edited, so moving to another page opens it in preview (the route reuses this component).
  let editingId = $state<string | null>(null);
  const editing = $derived(editingId === wikiPage.id);
  const startEditing = () => { editingId = wikiPage.id; };
  // Neither a spreadsheet nor a drawing has text to sync, write from a file or edit as markdown.
  const isDocument = $derived(wikiPage.bodyType === 'doc');

  // Saving while editing doesn't reload the page, so the editor keeps its state; closing does.
  // The page's links, on one line; a sync page's sources are those marked as sources (the
  // sidebar's Links toggles them), and only a sync writes its content.
  const sourceLinks = $derived(data.links ?? []);
  const syncSources = $derived(sourceLinks.filter((l: { readonly syncSource?: boolean }) => l.syncSource));
  const holder = $derived({ entityType: 'PAGE' as const, entityId: wikiPage.id });

  // "Make sync page": a document page only (a spreadsheet's rows aren't rewritten from sources).
  let makingSync = $state(false);
  const canMakeSync = $derived(!wikiPage.prompt && !makingSync && isDocument && !wikiPage.archivedAt);
  $effect(() => { void wikiPage.id; makingSync = false; });

  const handleAddLink = async (link: { readonly url: string; readonly title?: string }) => {
    await submitOrThrow(() => trpc().link.add.mutate({ entityType: 'PAGE', entityId: wikiPage.id, ...link }));
    await invalidateAll();
  };

  // From the sync banner: a new source, read on the next sync.
  const handleAddSource = async (link: { readonly url: string; readonly title?: string }) => {
    await submitOrThrow(() => trpc().link.add.mutate({ ...holder, ...link, syncSource: true }));
    await invalidateAll();
  };

  const handleUploadSyncSource = async (file: File): Promise<void> => {
    const linkId = await uploadFileLink('PAGE', wikiPage.id, file, { syncSource: true });
    await invalidateAll();
    transcribeInBackground(linkId);
  };

  // Files uploaded from Add link's "or upload a file" are links like any other, pointing at the
  // file in the page's folder; the newest one is what "Convert with Claude" writes the page from.
  const fileLink = $derived(newestFileLink(sourceLinks));

  let converting = $state(false);
  let convertNotice = $state<{ readonly tone: 'warning' | 'error'; readonly message: string } | null>(null);
  $effect(() => { void wikiPage.id; convertNotice = null; });

  const handleConvert = async (linkId: string | undefined = fileLink?.id) => {
    if (!linkId) return;
    converting = true;
    convertNotice = null;
    try {
      const warning = await convertFileLinkAndWait(linkId, 'PAGE', wikiPage.id);
      if (warning) convertNotice = { tone: 'warning', message: warning };
    } catch (e: unknown) {
      convertNotice = { tone: 'error', message: errorMessage(e) };
    } finally {
      converting = false;
      await invalidateAll();
    }
  };

  // Uploading a file to an empty page writes the page from it straight away, as on a doc.
  const handleUploadSource = async (file: File): Promise<void> => {
    const empty = !wikiPage.content.trim();
    const linkId = await uploadFileLink('PAGE', wikiPage.id, file);
    await invalidateAll();
    // Writing the page saves the file's text too; otherwise save it on its own. Writing it is
    // Remry Pro (AI assist), so without it the file stays a link, its text saved.
    if (empty && hasPro(page.data ?? {})) void handleConvert(linkId);
    else transcribeInBackground(linkId);
  };
  // "Sync now": the local Claude rewrites the page from its sources.
  const handleSyncNow = async () => {
    try {
      return await syncNowAndWait(holder);
    } finally {
      await invalidateAll();
    }
  };

  const uploadSource = $derived(!wikiPage.archivedAt && isDocument ? handleUploadSource : undefined);

  const handleClearSyncError = async () => {
    await submitOrThrow(() => trpc().sync.clearError.mutate(holder));
    await invalidateAll();
  };

  // "Trigger sync": the next Claude chat that uses Remry syncs it with its connectors.
  const handleRequestSync = async (requested: boolean) => {
    await submitOrThrow(() => trpc().sync.request.mutate({ ...holder, requested }));
    await invalidateAll();
  };

  // The Sync heading's switch: off pauses it (the prompt and sources stay), on resumes it.
  const handleSetSyncActive = async (active: boolean) => {
    await submitOrThrow(() => trpc().sync.setActive.mutate({ ...holder, active }));
    await invalidateAll();
  };

  const handleSavePrompt = async (prompt: string | null) => {
    await submitOrThrow(() => trpc().sync.setPrompt.mutate({ ...holder, prompt }));
    await invalidateAll();
  };

  const handleSaveContent = async (content: string) => {
    await submitOrThrow(() => trpc().page.update.mutate({ id: wikiPage.id, content }));
  };

  // A spreadsheet page's Full screen and Save sit beside Export (SheetActions), and Export
  // saves its changes first, as a doc's does.
  const sheet = new SheetControl();
  const handleSheetExport = async (e: MouseEvent) => {
    if (!sheet.dirty || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (await sheet.save()) await goto(wikiPrintUrl(wikiPage.id));
  };

  // Images pasted or dropped into the content upload on save, into the page's files.
  const handleUploadImage = async (file: File): Promise<string> => {
    const dataBase64 = await fileToBase64(file);
    const { key } = await submitOrThrow(() => trpc().page.uploadImage.mutate({ pageId: wikiPage.id, contentType: file.type as EditorImageType, dataBase64 }));
    return key;
  };

  // Keys are served by the files route, so resolving them needs no request.
  const handleResolveImages = async (keys: string[]): Promise<Record<string, string>> =>
    Object.fromEntries(keys.map((key) => [key, fileUrl(key)]));

  const handleCloseEditor = async () => {
    editingId = null;
    await invalidateAll();
  };

  // Drawings are free up to a number per notebook; past them the server's refusal says why.
  const drawingAllowance = $derived(page.data?.drawingAllowance as DrawingAllowanceView | undefined);

  // An empty page's type menu: Doc (what it is) or another type, as the Docs list's "+" offers;
  // Drawing says how many free ones are used, and wears the Pro icon once they're gone.
  const bodyTypeItems = $derived(
    BODY_TYPES.map((type) => ({
      label: BODY_LABELS[type],
      current: type === 'doc',
      onSelect: () => { if (type !== 'doc') void handleMakeBody(type); },
      ...(type === 'drawing' && drawingAllowance ? drawingMenuMarks(drawingAllowance) : {})
    }))
  );

  let sheetError = $state('');
  const handleMakeBody = async (bodyType: StructuredBody) => {
    sheetError = '';
    const outcome = await submit(() => trpc().page.update.mutate({ id: wikiPage.id, bodyType }));
    if (!outcome.ok) {
      sheetError = outcome.error;
      return;
    }
    await invalidateAll();
  };

  // "Share link": the server uploads an encrypted copy to excalidraw.com (drawing.shareLink).
  const handleShareDrawing = async (): Promise<string> =>
    (await submitOrThrow(() => trpc().drawing.shareLink.mutate({ pageId: wikiPage.id }))).url;

  // "From an Excalidraw link" on an empty drawing page, as on an empty drawing doc.
  const handleImportDrawing = async (url: string): Promise<void> => {
    await submitOrThrow(() => trpc().drawing.importLink.mutate({ url, pageId: wikiPage.id }));
    await invalidateAll();
  };

  // A drawing shows as a picture; clicking it (or Edit) opens the full-screen editor,
  // and closing it reloads the page so the picture shows what was drawn (BodyView).
  let drawingOpen = $state(false);
  $effect(() => { void wikiPage.id; drawingOpen = false; });

  const handleSetParent = async (parentId: string | null) => {
    await submitOrThrow(() => trpc().page.update.mutate({ id: wikiPage.id, parentId }));
    await invalidateAll();
  };

  const handleUnlinkChild = async (childId: string) => {
    await submitOrThrow(() => trpc().page.update.mutate({ id: childId, parentId: null }));
    await invalidateAll();
  };

  const handleDelete = async () => {
    await submitOrThrow(() => trpc().page.delete.mutate({ id: wikiPage.id }));
    await goto('/app/wiki');
  };

  let newChildTitle = $state('');
  let creatingChild = $state(false);
  let childError = $state('');

  const handleCreateChild = async () => {
    if (!newChildTitle.trim()) return;
    creatingChild = true;
    childError = '';
    const outcome = await submit(() => trpc().page.create.mutate({ title: newChildTitle.trim(), parentId: wikiPage.id }));
    creatingChild = false;
    if (!outcome.ok) {
      childError = outcome.error;
      return;
    }
    newChildTitle = '';
    await goto(outcome.value.path);
  };
</script>

{#snippet pageMeta()}
  <dl class="meta-list">
    <div>
      <dt>Parent</dt>
      <dd>
        {#if wikiPage.parent}
          <a href="/app/wiki/{wikiPage.parent.id}">{wikiPage.parent.title}</a>
          <ConfirmButton label="Unlink" confirmLabel="Unlink parent" onConfirm={() => handleSetParent(null)} />
        {:else}
          <InlinePicker label="Assign parent" options={parentOptions} placeholder="Select a parent page…" onPick={handleSetParent} />
        {/if}
      </dd>
    </div>
  </dl>
{/snippet}

<EntityDetailPage
  entityType="PAGE"
  entityId={wikiPage.id}
  archivedAt={wikiPage.archivedAt}
  entityName={wikiPage.title}
  breadcrumbLabel="Wiki"
  breadcrumbHref="/app/wiki"
  {breadcrumbTrail}
  editPopupTitle="Edit page"
  {docs}
  {notes}
  {todos}
  {relations}
  links={data.links}
  synced={!!wikiPage.prompt || makingSync}
  onFileLinkUploaded={(linkId) => {
    if (wikiPage.content.trim() || !isDocument || wikiPage.prompt) return false;
    void handleConvert(linkId);
    return true;
  }}
  renderMeta={editing ? undefined : pageMeta}
>
  {#snippet renderOverview()}
    {#if wikiPage.prompt}
      <SyncSection noun="page" prompt={wikiPage.prompt} links={syncSources} empty={!wikiPage.content.trim()} onSave={wikiPage.archivedAt ? undefined : handleSavePrompt} onAddLink={wikiPage.archivedAt ? undefined : handleAddSource} onUploadFile={wikiPage.archivedAt ? undefined : handleUploadSyncSource} onSyncNow={wikiPage.archivedAt ? undefined : handleSyncNow} requestedAt={wikiPage.syncRequestedAt} onRequest={wikiPage.archivedAt ? undefined : handleRequestSync} active={wikiPage.syncActive} onSetActive={wikiPage.archivedAt ? undefined : handleSetSyncActive} onClearError={handleClearSyncError} lastSync={wikiPage.lastSync} target={holder} onRefresh={invalidateAll} />
    {:else if makingSync}
      <SyncSection noun="page" prompt="" links={syncSources} creating onSave={async (prompt) => { await handleSavePrompt(prompt); makingSync = false; }} onAddLink={handleAddSource} onUploadFile={handleUploadSyncSource} onCancel={() => { makingSync = false; }} />
    {:else if sourceLinks.length > 0 || !wikiPage.archivedAt}
      <!-- Not a sync page: its links on one line all the same, as on a doc, with Add link and Make sync page. -->
      <SourceLinks links={sourceLinks} onAdd={wikiPage.archivedAt ? undefined : handleAddLink} onUploadFile={uploadSource} onMakeSync={canMakeSync ? () => { makingSync = true; } : undefined} makeSyncLabel="Make sync page" />
    {/if}
    {#if isStructuredBody(wikiPage.bodyType)}
      <section class="section">
        <div class="section-header sticky">
          <h4>{BODY_LABELS[wikiPage.bodyType]}</h4>
          <span class="content-actions">
            <a class="btn ghost sm" href={wikiPrintUrl(wikiPage.id)} onclick={wikiPage.bodyType === 'sheet' ? handleSheetExport : undefined}>Export</a>
            {#if wikiPage.bodyType === 'sheet'}
              <SheetActions control={sheet} editable={!wikiPage.archivedAt} />
            {/if}
            {#if wikiPage.bodyType === 'drawing'}
              <button type="button" class="btn icon sm" aria-label="{wikiPage.archivedAt ? 'Open' : 'Edit'} the drawing {wikiPage.title}" title={wikiPage.archivedAt ? 'Open full screen' : 'Edit drawing'} onclick={() => { drawingOpen = true; }}><PencilIcon /></button>
            {/if}
          </span>
        </div>
        {#key wikiPage.id}
          <BodyView bodyType={wikiPage.bodyType} content={wikiPage.content} title={wikiPage.title} editable={!wikiPage.archivedAt} onSave={handleSaveContent} onShare={handleShareDrawing} onImportLink={handleImportDrawing} onDrawingClosed={invalidateAll} bind:drawingOpen sheetControl={sheet} />
        {/key}
      </section>
    {:else if editing && !wikiPage.prompt}
      <!-- A section, so it keeps the Content section's gap below the sync banner or links line. -->
      <section class="section">
      <DocEditor
        title={wikiPage.title}
        content={wikiPage.content}
        onSave={handleSaveContent}
        onUploadImage={handleUploadImage}
        onResolveImages={handleResolveImages}
        onClose={handleCloseEditor}
        exportHref={wikiPrintUrl(wikiPage.id)}
        startIn="editor"
        showTitle={false}
        hasSourceFile={!!fileLink}
        {converting}
        {convertNotice}
        onConvert={wikiPage.archivedAt ? undefined : () => handleConvert()}
      />
      </section>
    {:else}
      <section class="section">
        <div class="section-header sticky">
          <h4>Content</h4>
          <span class="content-actions">
            {#if wikiPage.content.trim()}
              <a class="btn ghost sm" href={wikiPrintUrl(wikiPage.id)}>Export</a>
            {:else if fileLink && !converting && !wikiPage.archivedAt && isDocument && !wikiPage.prompt}
              <button type="button" class="btn ghost sm" title="Write the page from {fileLink.title ?? 'the newest file'}" onclick={() => handleConvert()}>Convert with {$assistantName}<ProIcon /></button>
            {/if}
            <!-- A sync page's content is written only by a sync. -->
            {#if !wikiPage.prompt}
              <button type="button" class="btn icon sm" aria-label="Edit the content of {wikiPage.title}" title="Edit content" onclick={startEditing}><PencilIcon /></button>
            {/if}
          </span>
        </div>
        {#if convertNotice}<p class={convertNotice.tone === 'error' ? 'form-error' : 'form-warning'} role="alert">{convertNotice.message}</p>{/if}
        {#if converting}
          <p class="text-sm muted" aria-busy="true">Converting the file with {$assistantName}… This can take a minute or two.</p>
        {:else if wikiPage.content.trim()}
          <div class="doc-text"><MarkdownRenderer content={wikiPage.content} /></div>
        {:else if wikiPage.prompt}
          <EmptyState message="Nothing synced yet." />
        {:else}
          {#if wikiPage.archivedAt}
            <EmptyState message="This page is empty." />
          {:else}
            <!-- An empty page picks its type (a doc until it's written) or is written as a doc. -->
            <div class="toolbar">
              <Menu label={BODY_LABELS.doc} items={bodyTypeItems} />
              <button type="button" class="btn sm ml-auto" onclick={startEditing}>Write it</button>
            </div>
          {/if}
          {#if sheetError}<p class="form-error">{sheetError}</p>{/if}
        {/if}
      </section>
    {/if}

    {#if !editing || !isDocument}
      <section class="section">
        <div class="section-header">
          <h4>Sub-pages <span class="count">{wikiPage.children.length}</span></h4>
        </div>
        {#if wikiPage.children.length > 0}
          <ul class="list">
            {#each subPageRows as { item: child, depth, children } (child.id)}
              <EntityRow href={child.path} label={child.title}>
                {#snippet lead()}
                  <TreeLead {depth} hasChildren={children.length > 0} expanded={!collapsed.has(child.id)} label={child.title} onToggle={() => toggleSubPage(child.id)} />
                {/snippet}
                <!-- Unlinking moves a direct sub-page to the top; deeper ones belong to their own parent. -->
                {#snippet actions()}{#if depth === 0}<ConfirmButton label="Unlink sub-page" variant="unlink" onConfirm={() => handleUnlinkChild(child.id)} />{/if}{/snippet}
              </EntityRow>
            {/each}
          </ul>
        {:else}
          <EmptyState message="No sub-pages." />
        {/if}
        <form class="toolbar child-form" onsubmit={(e: SubmitEvent) => { e.preventDefault(); handleCreateChild(); }}>
          <input type="text" class="sm" bind:value={newChildTitle} placeholder="New sub-page title" aria-label="New sub-page title" />
          <button type="submit" class="btn sm" disabled={creatingChild || !newChildTitle.trim()} aria-busy={creatingChild}>Add</button>
        </form>
        {#if childError}<p class="form-error">{childError}</p>{/if}
      </section>
    {/if}
  {/snippet}

  {#snippet renderAssetHeader()}
    {#if !wikiPage.archivedAt}<button type="button" class="btn ghost sm" onclick={() => openPopup('import')}>Import</button>{/if}
  {/snippet}

  {#snippet renderEditForm({ onSuccess, onCancel })}
    <PageForm initial={wikiPage} {onSuccess} {onCancel} onDelete={handleDelete} />
  {/snippet}
</EntityDetailPage>

<style lang="scss">
  .content-actions {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }
  .child-form {
    margin-top: var(--sp-2);
    max-width: 360px;
    input { flex: 1; }
  }
</style>

<Popup id="import" title="Import into {wikiPage.title}">
  <ImportForm under={{ type: 'PAGE', id: wikiPage.id, label: wikiPage.title }} onDone={() => closePopup({ invalidate: true })} onCancel={() => closePopup()} />
</Popup>
