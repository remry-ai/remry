<script lang="ts">
  import HomeTodos from '$lib/home/components/HomeTodos.svelte';
  import RecentUpdates from '$lib/home/components/RecentUpdates.svelte';
  import FocusGraph from '$lib/home/components/FocusGraph.svelte';
  import UpcomingBirthdays from '$lib/home/components/UpcomingBirthdays.svelte';
  import type { PageData } from './$types';

  const { data } = $props<{ data: PageData }>();
</script>

<svelte:head><title>Home</title></svelte:head>

<div class="page">
  <div class="home-grid" class:single={!data.todos && !data.birthdays}>
    {#if data.todos}<HomeTodos todos={data.todos.items} total={data.todos.total} page={data.todoPage} pageSize={data.todoPageSize} sort={data.todoSort} />{/if}
    <div class="side"><RecentUpdates updates={data.updates} /></div>
    {#if data.birthdays}<UpcomingBirthdays birthdays={data.birthdays} />{/if}
  </div>
  {#if data.graph.focus}
    <FocusGraph graph={{ ...data.graph, focus: data.graph.focus }} />
  {/if}
</div>

<style lang="scss">
  .home-grid {
    display: grid;
    // minmax(0, …): a long title truncates inside its panel instead of widening the column past the screen.
    grid-template-columns: repeat(2, minmax(0, 1fr));
    // Recent updates spans the right column, so Birthdays sits right under Todos rather than
    // below the taller of the two; row 2 takes whatever height is left (none without Birthdays).
    grid-template-rows: auto 1fr;
    gap: var(--sp-6);
    align-items: start;
    @include below-md {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: none;
    }
  }
  // Nothing for the left column: the updates take the width.
  .single {
    grid-template-columns: minmax(0, 1fr);
    .side { grid-column: auto; }
  }
  .side {
    grid-column: 2;
    grid-row: 1 / span 2;
    min-width: 0;
    @include below-md { grid-column: auto; grid-row: auto; }
  }
</style>
