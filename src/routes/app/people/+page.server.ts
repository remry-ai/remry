import type { PageServerLoad } from './$types';
import { trpc } from '$shared/trpc/client';
import { getReadyRegistry } from '$shared/db/bootstrap.server';
import { notebookModel, PREDEFINED_KINDS } from '$shared/modules/model';
import { resolvePeopleSections } from '$shared/modules/people-sections';
import { parseArchiveFilter } from '$shared/utils/archive';
import { FOCUS_TYPES } from '$shared/types/home';
import { parseTypedIdValue } from '$shared/utils/entity';
import { listGroupsWithMembers } from '$api/group/operations';
import { listGroupKinds } from '$api/group-kind/operations';
import { listProjects } from '$api/project/operations';
import { listGoals } from '$api/goal/operations';
import { listProjectDependencies } from '$api/project/dependencies';
import { defaultPeopleFocus, defaultPeopleView, parsePeopleView, peopleViews } from '$lib/person/people-view';

export const load: PageServerLoad = async ({ fetch, url, locals }) => {
  const client = trpc(fetch);
  const reg = await getReadyRegistry(locals.notebook.id);
  const model = notebookModel(locals.notebook);
  const kindsResult = await listGroupKinds(reg);
  const kinds = kindsResult.ok ? kindsResult.value : [];
  const sections = resolvePeopleSections(locals.notebook.people, kinds, PREDEFINED_KINDS);

  const views = peopleViews(model.has('projects') || model.has('goals'));
  const defaultView = defaultPeopleView(sections.shown.length > 0);
  const view = parsePeopleView(url.searchParams.get('view'), views, defaultView);
  const isWork = view === 'work';

  const [persons, groupsResult, projects, goals, dependencies] = await Promise.all([
    // Only the table has the archive filter; the rest show who's active.
    client.person.list.query({ archived: view === 'table' ? parseArchiveFilter(url.searchParams.get('archived')) : 'exclude' }),
    view === 'sections' || isWork ? listGroupsWithMembers(reg) : null,
    isWork && model.has('projects') ? listProjects(reg) : null,
    isWork && model.has('goals') ? listGoals(reg, {}) : null,
    isWork ? listProjectDependencies(reg) : null
  ]);
  const groups = groupsResult?.ok ? groupsResult.value : [];

  // The lists leave closed work (done, abandoned, dropped) out: the map shows what's under way.
  const work = dependencies?.ok
    ? {
        projects: projects?.ok ? projects.value : [],
        goals: goals?.ok ? goals.value : [],
        dependencies: dependencies.value,
        teams: groups.filter((g) => g.kind === 'TEAM'),
        departments: groups.filter((g) => g.kind === 'DEPARTMENT')
      }
    : null;

  // The graph centres on `?focus=` (a click moves it), else on me, else the first person.
  const asked = parseTypedIdValue(url.searchParams.get('focus') ?? '', FOCUS_TYPES);
  const fallback = persons.ok ? defaultPeopleFocus(persons.value) : null;
  const focus = asked ?? (fallback ? { type: 'PERSON' as const, id: fallback } : null);
  const graph = view === 'graph' && focus ? await client.home.graph.query({ focusType: focus.type, focusId: focus.id }) : null;

  return { persons, kinds, sections, groups, views, view, defaultView, work, graph: graph?.ok ? graph.value : null };
};
