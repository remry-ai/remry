<script lang="ts">
  import type { PageData } from './$types';
  import { page } from '$app/state';
  import Popup from '$lib/common/Popup.svelte';
  import PageHeader from '$lib/ui/PageHeader.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import ArchiveFilter from '$lib/ui/ArchiveFilter.svelte';
  import ParamToggle from '$lib/ui/ParamToggle.svelte';
  import FocusGraph from '$lib/home/components/FocusGraph.svelte';
  import PersonForm from '$lib/person/components/PersonForm.svelte';
  import PeopleSections from '$lib/person/components/PeopleSections.svelte';
  import PeopleSectionsForm from '$lib/person/components/PeopleSectionsForm.svelte';
  import WorkMap from '$lib/org/components/WorkMap.svelte';
  import PersonPeek from '$lib/person/components/PersonPeek.svelte';
  import PeekIcon from '$lib/ui/PeekIcon.svelte';
  import { openPeek, parsePeek, PEEK_PARAM } from '$lib/ui/peek-url';
  import { openPopup, closePopup } from '$lib/ui/popup-url';
  import { model } from '$lib/stores/notebook-model';
  import { fieldsFor, fieldText } from '$lib/person/fields';
  import type { PersonSummary } from '$shared/types/person';

  const { data } = $props<{ data: PageData }>();
  const persons = $derived((data.persons.ok ? data.persons.value : []) as readonly PersonSummary[]);
  // The columns People sections add (Title and Lead, How we know them and Birthday), and any with a value.
  const fields = $derived(fieldsFor($model, persons.map((p) => p.extensions)));
  // How each person relates to you, once someone is marked as you.
  const hasMe = $derived(persons.some((p) => p.isMe));

  const peekId = $derived(parsePeek(page.url.searchParams.get(PEEK_PARAM))?.id ?? null);
  const peeked = $derived(persons.find((p) => p.id === peekId) ?? null);

  const handleCreated = () => closePopup({ invalidate: true });

  const graph = $derived(data.view === 'graph' ? data.graph : null);
</script>

<svelte:head><title>People</title></svelte:head>

<div class="page" class:wide={data.view === 'sections' || data.view === 'work'}>
  <PageHeader title="People" description="Everyone in this notebook, the groups they're in, and the work they own.">
    <button type="button" class="btn" onclick={() => openPopup('people-sections')}>Edit sections</button>
    <a class="btn" href="/app/people/kinds">Relation kinds</a>
    <button type="button" class="btn primary" onclick={() => openPopup('new-person')}>Add person</button>
  </PageHeader>

  <div class="toolbar filters">
    {#if data.view === 'table'}<ArchiveFilter />{/if}
    <span class="spacer"></span>
    <ParamToggle param="view" options={data.views} defaultValue={data.defaultView} ariaLabel="View" />
  </div>

  {#if data.view === 'sections'}
    {#if data.sections.shown.length > 0}
      <PeopleSections sections={data.sections.shown} kinds={data.kinds} groups={data.groups} {persons} notebookId={data.notebook.id} />
    {:else}
      <EmptyState message="No sections shown." boxed>
        <button type="button" class="btn sm" onclick={() => openPopup('people-sections')}>Edit sections</button>
      </EmptyState>
    {/if}
  {:else if data.view === 'work'}
    {#if data.work}
      <WorkMap input={data.work} />
    {:else}
      <EmptyState boxed message="The work map couldn't be loaded. Reload the page to try again." />
    {/if}
  {:else if data.view === 'graph' && persons.length > 0}
    {#if graph?.focus}
      <FocusGraph graph={{ ...graph, focus: graph.focus }} />
    {:else}
      <EmptyState message="Nothing to show here." boxed />
    {/if}
  {:else if persons.length > 0}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            {#if hasMe}<th>To you</th>{/if}
            {#each fields as f (`${f.module}.${f.key}`)}<th>{f.label}</th>{/each}
            <th>Email</th>
          </tr>
        </thead>
        <tbody>
          {#each persons as person (person.id)}
            <tr class:active={peekId === person.id}>
              <td>
                <span class="person-name">
                  <a href={person.path}>{person.name}</a>{#if person.isMe} <span class="badge accent">You</span>{/if}{#if person.archivedAt} <span class="badge muted">Archived</span>{/if}
                  <span class="row-actions">
                    <button type="button" class="btn icon sm" aria-label="Peek at {person.name}" title="Peek" onclick={() => openPeek(person.id)}><PeekIcon /></button>
                  </span>
                </span>
              </td>
              {#if hasMe}<td class="text-2">{person.toMe.join(', ')}</td>{/if}
              {#each fields as f (`${f.module}.${f.key}`)}<td class="text-2">{fieldText(person.extensions, f) ?? ''}</td>{/each}
              <td class="text-2">{person.email ?? ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <EmptyState message="No people yet." boxed>
      <button type="button" class="btn sm" onclick={() => openPopup('new-person')}>Add person</button>
    </EmptyState>
  {/if}
</div>

{#if peekId}
  <PersonPeek id={peekId} toMe={peeked?.toMe ?? []} />
{/if}

<Popup id="people-sections" title="Edit sections" size="sm">
  <PeopleSectionsForm
    notebookId={data.notebook.id}
    shown={data.sections.shown}
    hidden={data.sections.hidden}
    onSuccess={() => closePopup({ invalidate: true })}
    onCancel={() => closePopup()}
  />
</Popup>

<Popup id="new-person" title="Add person">
  <PersonForm personOptions={persons} onSuccess={handleCreated} onCancel={() => closePopup()} />
</Popup>

<style lang="scss">
  .person-name {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
  }
</style>
