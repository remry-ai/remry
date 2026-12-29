import type { PageServerLoad } from './$types';
import { notebookModel } from '$shared/modules/model';
import { getReadyRegistry } from '$shared/db/bootstrap.server';
import { listGroupsWithMembers } from '$api/group/operations';
import { listGroupKinds } from '$api/group-kind/operations';
import { listPersons } from '$api/person/operations';
import { listProjects } from '$api/project/operations';
import { listGoals } from '$api/goal/operations';
import { listProjectDependencies } from '$api/project/dependencies';

// The org module's page: reporting lines (org_person leads), its Team and
// Department groups, outside companies (groups of external kinds: vendors,
// clients) with their contacts, and in the Work view who owns which projects and goals.
export const load: PageServerLoad = async ({ locals, url }) => {
  const reg = await getReadyRegistry(locals.notebook.id);
  const model = notebookModel(locals.notebook.sections);
  // The Work view needs something to own: projects or goals.
  const hasWork = model.shows('PROJECT') || model.shows('GOAL');
  const isWork = hasWork && url.searchParams.get('view') === 'work';

  const [kindsResult, groupsResult, personsResult, projectsResult, goalsResult, dependenciesResult] = await Promise.all([
    listGroupKinds(reg),
    listGroupsWithMembers(reg),
    listPersons(reg),
    isWork ? listProjects(reg) : null,
    isWork ? listGoals(reg, {}) : null,
    isWork ? listProjectDependencies(reg) : null
  ]);

  const kinds = kindsResult.ok ? kindsResult.value : [];
  const groups = groupsResult.ok ? groupsResult.value : [];
  const departments = groups.filter((g) => g.kind === 'DEPARTMENT');
  const teams = groups.filter((g) => g.kind === 'TEAM');
  // Each external kind (Vendor, Client…) with its groups, in kind order.
  const outside = kinds
    .filter((k) => k.external)
    .map((k) => ({ kind: k, groups: groups.filter((g) => g.kind === k.key) }));
  // Who counts as in the org: every non-external group, not only teams and departments.
  const memberships = groups.map((g) => ({ external: g.external, members: g.members }));
  const work = projectsResult?.ok && goalsResult?.ok && dependenciesResult?.ok
    // The lists leave closed work (done, abandoned, dropped) out: the map shows what's under way.
    ? {
        projects: model.shows('PROJECT') ? projectsResult.value : [],
        goals: model.shows('GOAL') ? goalsResult.value : [],
        dependencies: dependenciesResult.value,
        teams,
        departments
      }
    : null;

  // The org tree reads each person's lead from the org module's data.
  const persons = (personsResult.ok ? personsResult.value : []).map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    extensions: p.extensions,
    title: p.extensions.org?.title ?? null,
    leadId: p.extensions.org?.leadId ?? null,
    leadName: p.extensions.org?.leadName ?? null
  }));

  return { kinds, departments, teams, outside, memberships, persons, work, hasWork };
};
