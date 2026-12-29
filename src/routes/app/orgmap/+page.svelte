<script lang="ts">
  import Popup from '$lib/common/Popup.svelte';
  import PageHeader from '$lib/ui/PageHeader.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import InlinePicker from '$lib/ui/InlinePicker.svelte';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import PersonForm from '$lib/person/components/PersonForm.svelte';
  import GroupForm from '$lib/group/components/GroupForm.svelte';
  import PencilIcon from '$lib/ui/PencilIcon.svelte';
  import { openPopup, closePopup } from '$lib/ui/popup-url';
  import { invalidateAll } from '$app/navigation';
  import { trpc } from '$shared/trpc/client';
  import { submitOrThrow } from '$lib/ui/submit';
  import OrgTree from '$lib/org/components/OrgTree.svelte';
  import { buildOrgTree } from '$lib/org/org-tree';
  import { outsideContactIds } from '$lib/org/outside';
  import ParamToggle from '$lib/ui/ParamToggle.svelte';
  import WorkMap from '$lib/org/components/WorkMap.svelte';
  import { page } from '$app/state';
  import type { PageData } from './$types';

  const { data }: { data: PageData } = $props();
  const departments = $derived(data.departments);
  const teams = $derived(data.teams);
  const persons = $derived(data.persons);

  const outside = $derived(data.outside);
  const outsideGroups = $derived(outside.flatMap((o) => o.groups));

  // Contacts at vendors and clients who have no place in the org stay off the chart.
  const outsideIds = $derived(outsideContactIds(persons, data.memberships));
  const insiders = $derived(persons.filter((p) => !outsideIds.has(p.id)));
  const orgRoots = $derived(buildOrgTree(insiders));

  const VIEW_OPTIONS = [
    { id: 'people', name: 'Org chart' },
    { id: 'work', name: 'Owned work' }
  ];
  const isWork = $derived(data.hasWork && page.url.searchParams.get('view') === 'work');

  // Department and team names per person, shown as chips on tree rows.
  const groupsByPerson = $derived.by(() => {
    const map = new Map<string, string[]>();
    for (const group of [...departments, ...teams]) {
      for (const m of group.members) {
        const list = map.get(m.personId) ?? [];
        list.push(group.name);
        map.set(m.personId, list);
      }
    }
    return map;
  });

  // ----- Edit targets (derived objects re-read from data after invalidate) -----

  let editDeptId = $state<string | null>(null);
  let editTeamId = $state<string | null>(null);
  let editPersonId = $state<string | null>(null);
  let editOutsideId = $state<string | null>(null);
  // The kind a new outside company gets (Vendor, Client…).
  let addOutsideKind = $state<string | null>(null);

  const editDept = $derived(editDeptId ? departments.find((d) => d.id === editDeptId) ?? null : null);
  const editTeam = $derived(editTeamId ? teams.find((t) => t.id === editTeamId) ?? null : null);
  const editPerson = $derived(editPersonId ? persons.find((p) => p.id === editPersonId) ?? null : null);
  const editOutside = $derived(editOutsideId ? outsideGroups.find((g) => g.id === editOutsideId) ?? null : null);
  const editOutsideKindName = $derived(
    (editOutside?.kindName ?? outside.find((o) => o.kind.key === addOutsideKind)?.kind.name ?? 'company').toLowerCase()
  );

  const startEditDept = (id: string | null) => { editDeptId = id; openPopup('edit-department'); };
  const startEditTeam = (id: string | null) => { editTeamId = id; openPopup('edit-team'); };
  const startEditPerson = (id: string | null) => { editPersonId = id; openPopup('edit-person'); };
  const startEditOutside = (id: string | null, kind: string | null = null) => {
    editOutsideId = id;
    addOutsideKind = kind;
    openPopup('edit-outside');
  };

  const finish = async () => {
    editDeptId = null;
    editTeamId = null;
    editPersonId = null;
    editOutsideId = null;
    addOutsideKind = null;
    await closePopup({ invalidate: true });
  };
  const cancel = () => { closePopup(); };

  // Passed to each form's delete ConfirmButton, which shows a thrown error.
  const deleteDept = async () => {
    if (!editDept) return;
    const id = editDept.id;
    await submitOrThrow(() => trpc().group.delete.mutate({ id }));
    await finish();
  };
  const deleteTeam = async () => {
    if (!editTeam) return;
    const id = editTeam.id;
    await submitOrThrow(() => trpc().group.delete.mutate({ id }));
    await finish();
  };
  const deleteOutside = async () => {
    if (!editOutside) return;
    const id = editOutside.id;
    await submitOrThrow(() => trpc().group.delete.mutate({ id }));
    await finish();
  };
  const deletePerson = async () => {
    if (!editPerson) return;
    const id = editPerson.id;
    await submitOrThrow(() => trpc().person.delete.mutate({ id }));
    await finish();
  };

  // ----- Memberships (derived from loaded org data so add/remove refreshes automatically) -----

  const personDeptMemberships = $derived(
    editPersonId
      ? departments
          .filter((d) => d.members.some((m) => m.personId === editPersonId))
          .map((d) => ({ id: d.id, name: d.name }))
      : []
  );

  const personTeamMemberships = $derived(
    editPersonId
      ? teams
          .filter((t) => t.members.some((m) => m.personId === editPersonId))
          .map((t) => ({ id: t.id, name: t.name }))
      : []
  );

  const availablePersonsForDept = $derived(
    editDept ? persons.filter((p) => !editDept.members.some((m) => m.personId === p.id)) : []
  );
  const availablePersonsForTeam = $derived(
    editTeam ? persons.filter((p) => !editTeam.members.some((m) => m.personId === p.id)) : []
  );
  const availablePersonsForOutside = $derived(
    editOutside ? persons.filter((p) => !editOutside.members.some((m) => m.personId === p.id)) : []
  );
  const availableDeptsForPerson = $derived(
    editPersonId ? departments.filter((d) => !d.members.some((m) => m.personId === editPersonId)) : []
  );
  const availableTeamsForPerson = $derived(
    editPersonId ? teams.filter((t) => !t.members.some((m) => m.personId === editPersonId)) : []
  );
  // Departments are an exclusive group kind, so adding a person to one moves them.
  const addMember = async (groupId: string, personId: string) => {
    await submitOrThrow(() => trpc().group.addMember.mutate({ groupId, personId }));
    await invalidateAll();
  };
  const removeMember = async (groupId: string, personId: string) => {
    await submitOrThrow(() => trpc().group.removeMember.mutate({ groupId, personId }));
    await invalidateAll();
  };
  // A notebook made before vendors and clients came with the org module doesn't have their kinds.
  let addingKinds = $state(false);
  const addOutsideKinds = async () => {
    addingKinds = true;
    try {
      for (const k of [{ key: 'VENDOR', name: 'Vendor', plural: 'Vendors' }, { key: 'CLIENT', name: 'Client', plural: 'Clients' }]) {
        if (data.kinds.some((existing) => existing.key === k.key)) continue;
        await submitOrThrow(() => trpc().groupKind.create.mutate({ ...k, external: true }));
      }
    } finally {
      addingKinds = false;
      await invalidateAll();
    }
  };

  const addDeptMember = addMember;
  const removeDeptMember = removeMember;
  const addTeamMember = addMember;
  const removeTeamMember = removeMember;
</script>

<svelte:head><title>Org</title></svelte:head>

<div class="page wide">
  <PageHeader title="Org" description="Reporting lines, departments and teams, vendors and clients, and the work each one owns.">
    <button type="button" class="btn sm" onclick={() => startEditDept(null)}>Add department</button>
    <button type="button" class="btn sm" onclick={() => startEditTeam(null)}>Add team</button>
    <button type="button" class="btn primary sm" onclick={() => startEditPerson(null)}>Add person</button>
  </PageHeader>

  {#snippet viewToggle()}
    {#if data.hasWork}<ParamToggle param="view" options={VIEW_OPTIONS} defaultValue="people" ariaLabel="View" />{/if}
  {/snippet}

  {#if isWork}
    <section class="section">
      <div class="section-header"><h2>Owned work</h2></div>
      <div class="view-tools">{@render viewToggle()}</div>
      {#if data.work}
        <WorkMap input={data.work} />
      {:else}
        <EmptyState boxed message="The work map couldn't be loaded. Reload the page to try again." />
      {/if}
    </section>
  {:else}
    <section class="section">
      <div class="section-header"><h2>Reporting lines</h2></div>
      {#if persons.length === 0}
        <div class="view-tools">{@render viewToggle()}</div>
        <EmptyState message="No people yet." />
      {:else}
        <OrgTree roots={orgRoots} {groupsByPerson} onEdit={startEditPerson} notebookId={data.notebook.id} tools={viewToggle} />
      {/if}
    </section>

    <section class="section">
      <div class="section-header"><h2>Departments <span class="count">{departments.length}</span></h2></div>
      {#if departments.length === 0}
        <EmptyState message="No departments yet." />
      {:else}
        <ul class="group-list">
          {#each departments as dept (dept.id)}
            <li class="card compact hover group-card">
              <a class="group-title truncate" href="/app/groups/{dept.id}">{dept.name}</a>
              <button type="button" class="btn icon sm edit" onclick={() => startEditDept(dept.id)} aria-label="Edit {dept.name}" title="Edit"><PencilIcon /></button>
              <span class="badge muted">{dept.members.length}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="section">
      <div class="section-header"><h2>Teams <span class="count">{teams.length}</span></h2></div>
      {#if teams.length === 0}
        <EmptyState message="No teams yet." />
      {:else}
        <ul class="group-list">
          {#each teams as team (team.id)}
            <li class="card compact hover group-card">
              <a class="group-title truncate" href="/app/groups/{team.id}">{team.name}</a>
              <button type="button" class="btn icon sm edit" onclick={() => startEditTeam(team.id)} aria-label="Edit {team.name}" title="Edit"><PencilIcon /></button>
              <span class="badge muted">{team.members.length}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="section">
      <div class="section-header"><h2>Outside <span class="count">{outsideGroups.length}</span></h2></div>
      {#if outside.length === 0}
        <EmptyState message="Vendors and clients are outside companies; their contacts stay off the chart.">
          <button type="button" class="btn sm" disabled={addingKinds} aria-busy={addingKinds} onclick={addOutsideKinds}>Add vendors and clients</button>
        </EmptyState>
      {:else}
        {#each outside as { kind, groups } (kind.key)}
          <div class="outside-kind">
            <div class="section-header">
              <h3>{kind.plural} <span class="count">{groups.length}</span></h3>
              <button type="button" class="btn ghost sm" onclick={() => startEditOutside(null, kind.key)}>Add {kind.name.toLowerCase()}</button>
            </div>
            {#if groups.length === 0}
              <EmptyState small message="No {kind.plural.toLowerCase()} yet." />
            {:else}
              <ul class="group-list">
                {#each groups as group (group.id)}
                  <li class="card compact hover group-card">
                    <span class="group-text">
                      <a class="group-title truncate" href="/app/groups/{group.id}">{group.name}</a>
                      {#if group.owner}<span class="owner muted truncate">Owner: {group.owner.name}</span>{/if}
                    </span>
                    <button type="button" class="btn icon sm edit" onclick={() => startEditOutside(group.id)} aria-label="Edit {group.name}" title="Edit"><PencilIcon /></button>
                    <span class="badge muted" title="Contacts">{group.members.length}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/each}
      {/if}
    </section>
  {/if}
</div>

<Popup id="edit-outside" title={editOutside ? `Edit ${editOutsideKindName}` : `Add ${editOutsideKindName}`}>
  {#key editOutsideId ?? addOutsideKind}
    <GroupForm
      initial={editOutside ?? { kind: addOutsideKind ?? outside[0]?.kind.key }}
      kinds={outside.map((o) => o.kind)}
      personOptions={insiders}
      onSuccess={finish}
      onCancel={cancel}
      onDelete={editOutside ? deleteOutside : undefined}
    />
  {/key}
  {#if editOutside}
    <div class="members">
      <div class="section-header"><h4>Contacts <span class="count">{editOutside.members.length}</span></h4></div>
      {#if editOutside.members.length === 0}
        <EmptyState message="No contacts yet." />
      {:else}
        <ul class="list">
          {#each editOutside.members as m (m.personId)}
            <li class="list-row">
              <span class="grow truncate">{m.personName}</span>
              <span class="row-actions"><ConfirmButton label="Remove contact" variant="unlink" onConfirm={() => removeMember(editOutside.id, m.personId)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add contact" options={availablePersonsForOutside} placeholder="Select a person…" onPick={(id) => addMember(editOutside.id, id)} />
    </div>
  {/if}
</Popup>

<Popup id="edit-department" title={editDept ? 'Edit department' : 'Add department'}>
  <GroupForm initial={editDept ?? { kind: 'DEPARTMENT' }} kinds={data.kinds} onSuccess={finish} onCancel={cancel} onDelete={editDept ? deleteDept : undefined} />
  {#if editDept}
    <div class="members">
      <div class="section-header"><h4>Members <span class="count">{editDept.members.length}</span></h4></div>
      {#if editDept.members.length === 0}
        <EmptyState message="No members yet." />
      {:else}
        <ul class="list">
          {#each editDept.members as m (m.personId)}
            <li class="list-row">
              <span class="grow truncate">{m.personName}</span>
              <span class="row-actions"><ConfirmButton label="Remove member" variant="unlink" onConfirm={() => removeDeptMember(editDept.id, m.personId)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add member" options={availablePersonsForDept} placeholder="Select a person…" onPick={(id) => addDeptMember(editDept.id, id)} />
    </div>
  {/if}
</Popup>

<Popup id="edit-team" title={editTeam ? 'Edit team' : 'Add team'}>
  <GroupForm initial={editTeam ?? { kind: 'TEAM' }} kinds={data.kinds} onSuccess={finish} onCancel={cancel} onDelete={editTeam ? deleteTeam : undefined} />
  {#if editTeam}
    <div class="members">
      <div class="section-header"><h4>Members <span class="count">{editTeam.members.length}</span></h4></div>
      {#if editTeam.members.length === 0}
        <EmptyState message="No members yet." />
      {:else}
        <ul class="list">
          {#each editTeam.members as m (m.personId)}
            <li class="list-row">
              <span class="grow truncate">{m.personName}</span>
              <span class="row-actions"><ConfirmButton label="Remove member" variant="unlink" onConfirm={() => removeTeamMember(editTeam.id, m.personId)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add member" options={availablePersonsForTeam} placeholder="Select a person…" onPick={(id) => addTeamMember(editTeam.id, id)} />
    </div>
  {/if}
</Popup>

<Popup id="edit-person" title={editPerson ? 'Edit person' : 'Add person'}>
  {#key editPersonId}
    <PersonForm initial={editPerson ?? {}} personOptions={persons} onSuccess={finish} onCancel={cancel} onDelete={editPerson ? deletePerson : undefined} />
  {/key}
  {#if editPerson}
    <div class="members">
      <div class="section-header"><h4>Departments</h4></div>
      {#if personDeptMemberships.length === 0}
        <EmptyState message="Not in any department." />
      {:else}
        <ul class="list">
          {#each personDeptMemberships as d (d.id)}
            <li class="list-row">
              <span class="grow truncate">{d.name}</span>
              <span class="row-actions"><ConfirmButton label="Remove from department" variant="unlink" onConfirm={() => removeDeptMember(d.id, editPerson.id)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add to department" options={availableDeptsForPerson} placeholder="Select a department…" onPick={(id) => addDeptMember(id, editPerson.id)} />
    </div>
    <div class="members">
      <div class="section-header"><h4>Teams</h4></div>
      {#if personTeamMemberships.length === 0}
        <EmptyState message="Not on any team." />
      {:else}
        <ul class="list">
          {#each personTeamMemberships as t (t.id)}
            <li class="list-row">
              <span class="grow truncate">{t.name}</span>
              <span class="row-actions"><ConfirmButton label="Remove from team" variant="unlink" onConfirm={() => removeTeamMember(t.id, editPerson.id)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add to team" options={availableTeamsForPerson} placeholder="Select a team…" onPick={(id) => addTeamMember(id, editPerson.id)} />
    </div>
  {/if}
</Popup>

<style lang="scss">
  // Where the view toggle sits when there's no org chart tools row to hold it.
  .view-tools {
    display: flex;
    justify-content: flex-end;
    margin-bottom: var(--sp-2);
  }
  .group-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: var(--sp-2);
  }
  .group-card {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3);
    .edit { opacity: 0; margin-left: auto; }
    &:hover .edit, &:focus-within .edit { opacity: 1; }
    .badge { flex-shrink: 0; }
  }
  .group-title { flex: 1; min-width: 0; font-weight: 500; color: var(--text); }
  .group-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    .owner { font-size: var(--fs-sm); }
  }
  .outside-kind + .outside-kind { margin-top: var(--sp-4); }
  .members {
    margin-top: var(--sp-5);
    padding-top: var(--sp-4);
    border-top: 1px solid var(--border);
    .list { margin-bottom: var(--sp-2); }
  }
</style>
