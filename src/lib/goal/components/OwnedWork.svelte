<script lang="ts">
  // "Goals" and "Projects owned" sections for a person, team or department overview.
  import EntityRow from '$lib/ui/EntityRow.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import GoalRows from './GoalRows.svelte';
  import type { GoalSummary } from '$shared/types/goals';
  import StatusBadge from '$lib/project/components/StatusBadge.svelte';
  import { model } from '$lib/stores/notebook-model';
  import { isGoalClosed } from '$shared/types/enums';
  import { CLOSED_PROJECT_STATUSES } from '$shared/utils/project-status';

  interface OwnedProject {
    readonly id: string;
    readonly name: string;
    readonly status: string | null;
    readonly path: string;
  }

  interface Props {
    readonly goals: readonly GoalSummary[];
    readonly projects: readonly OwnedProject[];
    /** Leave out a section with nothing in it at all (the page says so in one line instead). */
    readonly hideEmpty?: boolean;
  }

  const { goals, projects, hideEmpty = false }: Props = $props();

  // Closed work (done, abandoned, dropped) stays out of the counts and lists, under a folded line.
  const isProjectClosed = (p: OwnedProject): boolean => (CLOSED_PROJECT_STATUSES as readonly (string | null)[]).includes(p.status);
  const activeGoals = $derived(goals.filter((g) => !isGoalClosed(g.status)));
  const doneGoals = $derived(goals.filter((g) => isGoalClosed(g.status)));
  const activeProjects = $derived(projects.filter((p) => !isProjectClosed(p)));
  const doneProjects = $derived(projects.filter(isProjectClosed));
</script>

{#snippet projectRows(rows: readonly OwnedProject[])}
  <ul class="list">
    {#each rows as project (project.id)}
      <EntityRow href={project.path} label={project.name}>
        <StatusBadge status={project.status} />
      </EntityRow>
    {/each}
  </ul>
{/snippet}

<!-- Each only when the notebook has its section on. -->
{#if $model.has('goals') && !(hideEmpty && goals.length === 0)}
<section class="section">
  <div class="section-header">
    <h4>Goals <span class="count">{activeGoals.length}</span></h4>
  </div>
  {#if activeGoals.length > 0}
    <GoalRows goals={activeGoals} />
  {:else}
    <EmptyState message={doneGoals.length > 0 ? 'No active goals.' : 'No goals owned.'} />
  {/if}
  {#if doneGoals.length > 0}
    <details class="done">
      <summary>Done or dropped ({doneGoals.length})</summary>
      <GoalRows goals={doneGoals} />
    </details>
  {/if}
</section>
{/if}

{#if $model.shows('PROJECT') && !(hideEmpty && projects.length === 0)}
<section class="section">
  <div class="section-header">
    <h4>Projects owned <span class="count">{activeProjects.length}</span></h4>
  </div>
  {#if activeProjects.length > 0}
    {@render projectRows(activeProjects)}
  {:else}
    <EmptyState message={doneProjects.length > 0 ? 'No active projects.' : 'No projects owned.'} />
  {/if}
  {#if doneProjects.length > 0}
    <details class="done">
      <summary>Done or abandoned ({doneProjects.length})</summary>
      {@render projectRows(doneProjects)}
    </details>
  {/if}
</section>
{/if}

<style lang="scss">
  .done { margin-top: var(--sp-2); }
</style>
