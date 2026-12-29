<script lang="ts">
  // The People page's sections, in the notebook's order: the org chart, and a list of groups
  // per kind. Its popups edit a group (with its members) and a person (with their groups).
  import { invalidateAll } from '$app/navigation';
  import { trpc } from '$shared/trpc/client';
  import { ORG_CHART, type PeopleSection } from '$shared/modules/people-sections';
  import type { GroupKindDefinition, GroupWithMembers } from '$shared/types/groups';
  import type { PersonSummary } from '$shared/types/person';
  import Popup from '$lib/common/Popup.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import InlinePicker from '$lib/ui/InlinePicker.svelte';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import PencilIcon from '$lib/ui/PencilIcon.svelte';
  import { openPopup, closePopup } from '$lib/ui/popup-url';
  import { submitOrThrow } from '$lib/ui/submit';
  import GroupForm from '$lib/group/components/GroupForm.svelte';
  import OrgTree from '$lib/org/components/OrgTree.svelte';
  import { buildOrgTree } from '$lib/org/org-tree';
  import { outsideContactIds } from '$lib/org/outside';
  import PersonForm from './PersonForm.svelte';

  interface Props {
    readonly sections: readonly PeopleSection[];
    readonly kinds: readonly GroupKindDefinition[];
    readonly groups: readonly GroupWithMembers[];
    readonly persons: readonly PersonSummary[];
    readonly notebookId: string;
  }

  const { sections, kinds, groups, persons, notebookId }: Props = $props();

  // ----- Org chart -----

  const chartPersons = $derived(persons.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    title: p.extensions.org?.title ?? null,
    leadId: p.extensions.org?.leadId ?? null,
    leadName: p.extensions.org?.leadName ?? null
  })));
  // Contacts at outside companies (a vendor, a client) with no place in the org stay off the chart.
  const outsideIds = $derived(outsideContactIds(chartPersons, groups));
  const insiders = $derived(chartPersons.filter((p) => !outsideIds.has(p.id)));
  const orgRoots = $derived(buildOrgTree(insiders));

  const groupsOf = (key: string): readonly GroupWithMembers[] => groups.filter((g) => g.kind === key);

  // Chips on the chart: each person's groups in the shown sections, outside companies aside.
  const groupsByPerson = $derived.by(() => {
    const map = new Map<string, string[]>();
    for (const group of sections.flatMap((s) => groupsOf(s.key)).filter((g) => !g.external)) {
      for (const m of group.members) map.set(m.personId, [...(map.get(m.personId) ?? []), group.name]);
    }
    return map;
  });

  // ----- Edit targets (re-read from the data after each change) -----

  let groupId = $state<string | null>(null);
  // The kind a new group gets.
  let newKind = $state<string | null>(null);
  let personId = $state<string | null>(null);

  const editGroup = $derived(groups.find((g) => g.id === groupId) ?? null);
  const editPerson = $derived(persons.find((p) => p.id === personId) ?? null);
  const kind = $derived(kinds.find((k) => k.key === (editGroup?.kind ?? newKind)) ?? null);
  const kindName = $derived(kind?.name.toLowerCase() ?? 'group');
  const memberWord = $derived(kind?.external ? 'contact' : 'member');

  const startEditGroup = (id: string) => { groupId = id; newKind = null; void openPopup('edit-group'); };
  const startAddGroup = (key: string) => { groupId = null; newKind = key; void openPopup('edit-group'); };
  const startEditPerson = (id: string) => { personId = id; void openPopup('edit-person'); };

  const finish = () => closePopup({ invalidate: true });
  const cancel = () => { void closePopup(); };

  // Passed to the forms' delete buttons, which show a thrown error.
  const deleteGroup = async (id: string) => {
    await submitOrThrow(() => trpc().group.delete.mutate({ id }));
    await finish();
  };
  const deletePerson = async (id: string) => {
    await submitOrThrow(() => trpc().person.delete.mutate({ id }));
    await finish();
  };

  // ----- Memberships -----

  const nonMembers = $derived(editGroup ? persons.filter((p) => !editGroup.members.some((m) => m.personId === p.id)) : []);
  const isIn = (g: GroupWithMembers, id: string): boolean => g.members.some((m) => m.personId === id);
  const personGroups = $derived(editPerson ? groups.filter((g) => isIn(g, editPerson.id)) : []);
  const groupOptions = $derived(
    editPerson ? groups.filter((g) => !isIn(g, editPerson.id)).map((g) => ({ id: g.id, name: g.name, group: g.kindName })) : []
  );

  // In an exclusive kind (a department), adding a person moves them.
  const addMember = async (group: string, person: string) => {
    await submitOrThrow(() => trpc().group.addMember.mutate({ groupId: group, personId: person }));
    await invalidateAll();
  };
  const removeMember = async (group: string, person: string) => {
    await submitOrThrow(() => trpc().group.removeMember.mutate({ groupId: group, personId: person }));
    await invalidateAll();
  };
</script>

{#each sections as section (section.key)}
  {#if section.key === ORG_CHART}
    <section class="section">
      <div class="section-header"><h2>{section.name}</h2></div>
      {#if insiders.length === 0}
        <EmptyState message="No people yet." />
      {:else}
        <OrgTree roots={orgRoots} {groupsByPerson} onEdit={startEditPerson} {notebookId} />
      {/if}
    </section>
  {:else}
    {@const items = groupsOf(section.key)}
    {@const definition = kinds.find((k) => k.key === section.key)}
    <section class="section">
      <div class="section-header">
        <h2>{section.name} <span class="count">{items.length}</span></h2>
        <button type="button" class="btn ghost sm" onclick={() => startAddGroup(section.key)}>Add {definition?.name.toLowerCase() ?? 'group'}</button>
      </div>
      {#if items.length === 0}
        <EmptyState message="No {section.name.toLowerCase()} yet." />
      {:else}
        <ul class="group-list">
          {#each items as group (group.id)}
            <li class="card compact hover group-card">
              <span class="group-text">
                <a class="group-title truncate" href="/app/groups/{group.id}">{group.name}</a>
                {#if group.owner}<span class="owner muted truncate">Owner: {group.owner.name}</span>{/if}
              </span>
              <button type="button" class="btn icon sm edit" onclick={() => startEditGroup(group.id)} aria-label="Edit {group.name}" title="Edit"><PencilIcon /></button>
              <span class="badge muted" title={definition?.external ? 'Contacts' : 'Members'}>{group.members.length}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
{/each}

<Popup id="edit-group" title="{editGroup ? 'Edit' : 'Add'} {kindName}">
  {#key groupId ?? newKind}
    <GroupForm
      initial={editGroup ?? { kind: newKind ?? undefined }}
      {kinds}
      personOptions={kind?.external ? insiders : undefined}
      onSuccess={finish}
      onCancel={cancel}
      onDelete={editGroup ? () => deleteGroup(editGroup.id) : undefined}
    />
  {/key}
  {#if editGroup}
    <div class="members">
      <div class="section-header"><h4>{kind?.external ? 'Contacts' : 'Members'} <span class="count">{editGroup.members.length}</span></h4></div>
      {#if editGroup.members.length === 0}
        <EmptyState message="No {memberWord}s yet." />
      {:else}
        <ul class="list">
          {#each editGroup.members as m (m.personId)}
            <li class="list-row">
              <span class="grow truncate">{m.personName}</span>
              <span class="row-actions"><ConfirmButton label="Remove {memberWord}" variant="unlink" onConfirm={() => removeMember(editGroup.id, m.personId)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      <InlinePicker label="Add {memberWord}" options={nonMembers} placeholder="Select a person…" onPick={(id) => addMember(editGroup.id, id)} />
    </div>
  {/if}
</Popup>

<Popup id="edit-person" title="Edit person">
  {#if editPerson}
    {#key editPerson.id}
      <PersonForm initial={editPerson} personOptions={persons} onSuccess={finish} onCancel={cancel} onDelete={() => deletePerson(editPerson.id)} />
    {/key}
    <div class="members">
      <div class="section-header"><h4>Groups <span class="count">{personGroups.length}</span></h4></div>
      {#if personGroups.length === 0}
        <EmptyState message="Not in any group." />
      {:else}
        <ul class="list">
          {#each personGroups as g (g.id)}
            <li class="list-row">
              <span class="grow truncate">{g.name} <span class="muted text-sm">{g.kindName}</span></span>
              <span class="row-actions"><ConfirmButton label="Remove from {g.name}" variant="unlink" onConfirm={() => removeMember(g.id, editPerson.id)} /></span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if groupOptions.length > 0}
        <InlinePicker label="Add to group" options={groupOptions} placeholder="Select a group…" onPick={(id) => addMember(id, editPerson.id)} />
      {/if}
    </div>
  {/if}
</Popup>

<style lang="scss">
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
  .group-title { min-width: 0; font-weight: 500; color: var(--text); }
  .group-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    .owner { font-size: var(--fs-sm); }
  }
  .members {
    margin-top: var(--sp-5);
    padding-top: var(--sp-4);
    border-top: 1px solid var(--border);
    .list { margin-bottom: var(--sp-2); }
  }
</style>
