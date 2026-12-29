// Every /app page's server load, in notebooks with different sections on, with its tRPC calls
// answered by the real router: none may throw. A load that asks for something the
// notebook has off (goal.list with goals off) gets a FORBIDDEN,
// which throws from the client and made every project page without goals a 500
// before 0.16.65. Pages are found with import.meta.glob, so a new page is covered too.

import { beforeAll, describe, expect, it } from 'vitest';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { isRedirect } from '@sveltejs/kit';
import { appRouter } from '../../src/shared/trpc/router';
import { createCallerFactory } from '../../src/shared/trpc/init';
import { createNotebookContext } from '../../src/shared/trpc/context.server';
import { TRPC_BASE_PATH } from '../../src/shared/trpc/config';
import { DEFAULT_SECTIONS } from '../../src/shared/modules/sections';
import { MODULE_IDS, type ModuleId } from '../../src/shared/modules/types';
import { notebookModel } from '../../src/shared/modules/model';
import type { NotebookInfo } from '../../src/shared/types/notebook';
import { createBranding } from '../../src/api/branding/operations';
import { getRegistry } from '../../src/shared/registry.server';
import { TEST_NOTEBOOK } from './test-notebooks';

type Load = (event: Record<string, unknown>) => unknown;

const pages = import.meta.glob<{ readonly load?: Load }>('../../src/routes/app/**/+page.server.ts', { eager: true });

/** `../../src/routes/app/projects/[id]/+page.server.ts` → `/app/projects/[id]`. */
const routeOf = (file: string): string => file.replace('../../src/routes', '').replace(/\/\+page\.server\.ts$/, '');

const must = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!result.ok) throw result.error;
  return result.value;
};

const WORK: NotebookInfo = { id: TEST_NOTEBOOK, name: 'Notebook', sections: DEFAULT_SECTIONS, createdAt: '' };
/** The notebooks the pages load in: both presets, every optional section off, and mixes neither preset has. */
const SECTIONS = {
  work: DEFAULT_SECTIONS,
  home: ['projects', 'wiki', 'todos', 'personal'],
  bare: [],
  goals: ['org', 'goals'],
  todos: ['todos', 'personal']
} as const satisfies Record<string, readonly ModuleId[]>;
type Which = keyof typeof SECTIONS;

/** One of each entity a detail page shows, keyed by the route's first segment. */
type Ids = Record<string, string>;

const seed = async (notebook: NotebookInfo): Promise<Ids> => {
  // Everything exists, as in a notebook that turned sections off after using them.
  const api = createCallerFactory(appRouter)(await createNotebookContext({ ...notebook, sections: MODULE_IDS }));
  const person = must(await api.person.create({ name: `Page person ${notebook.id}` }));
  const group = must(await api.group.create({ kind: 'TEAM', name: `Page group ${notebook.id}` }));
  const project = must(await api.project.create({ name: `Launch plans ${notebook.id}`, ownerType: 'PERSON', ownerId: person.id }));
  const page = must(await api.page.create({ title: `Page ${notebook.id}`, content: 'Hello' }));
  const doc = must(await api.doc.add({ entityType: 'PROJECT', entityId: project.id, title: 'Plan' }));
  must(await api.todo.create({ title: 'Book venue', entityType: 'PROJECT', entityId: project.id }));
  // branding.create needs a Pro license; the operation doesn't.
  const branding = must(await createBranding(getRegistry(notebook.id), { name: `Brand ${notebook.id}` }));
  const goal = must(await api.goal.create({ title: 'Ship it', ownerType: 'PERSON', ownerId: person.id }));
  must(await api.goal.addProject({ goalId: goal.id, projectId: project.id }));
  return { branding: branding.id, people: person.id, groups: group.id, teams: group.id, departments: group.id, projects: project.id, wiki: page.id, docs: doc.id, goals: goal.id };
};

/** SvelteKit's `fetch` for a load: tRPC requests go to the router with the notebook's context. */
const fetchFor = (notebook: NotebookInfo) => async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const req = new Request(new URL(String(input), 'http://127.0.0.1'), init);
  if (!new URL(req.url).pathname.startsWith(TRPC_BASE_PATH)) throw new Error(`Unexpected fetch in a load: ${req.url}`);
  return fetchRequestHandler({ endpoint: TRPC_BASE_PATH, req, router: appRouter, createContext: () => createNotebookContext(notebook) });
};

const runLoad = async (notebook: NotebookInfo, ids: Ids, route: string, load: Load): Promise<unknown> => {
  const id = ids[route.split('/')[2] ?? ''];
  const pathname = route.replace('[id]', id ?? 'missing');
  const jar = new Map<string, string>();
  return load({
    fetch: fetchFor(notebook),
    params: { id },
    url: new URL(pathname, 'http://127.0.0.1'),
    locals: { notebook },
    cookies: { get: (name: string) => jar.get(name), set: (name: string, value: string) => void jar.set(name, value) },
    parent: async () => ({}),
    depends: () => undefined,
    setHeaders: () => undefined
  });
};

const notebooks = {} as Record<Which, { info: NotebookInfo; ids: Ids }>;

beforeAll(async () => {
  const api = createCallerFactory(appRouter)(await createNotebookContext(WORK));
  for (const which of Object.keys(SECTIONS) as Which[]) {
    // Created with every section, for their group and relation kinds, then cut down to its own.
    const info = which === 'work' ? WORK : must(await api.notebook.create({ id: `pages-${which}`, name: `Pages ${which}`, sections: [...MODULE_IDS] }));
    const ids = await seed(info);
    notebooks[which] = { info: which === 'work' ? WORK : must(await api.notebook.setSections({ id: info.id, sections: [...SECTIONS[which]] })), ids };
  }
});

it('finds the app\'s pages', () => {
  expect(Object.keys(pages).map(routeOf)).toEqual(expect.arrayContaining(['/app', '/app/projects/[id]', '/app/people/[id]']));
});

describe.each(Object.keys(SECTIONS) as Which[])('every page in the %s notebook', (which) => {
  const routes = Object.entries(pages).filter(([, mod]) => mod.load).map(([file, mod]) => [routeOf(file), mod.load!] as const);

  it.each(routes)('%s loads', async (route, load) => {
    const { info, ids } = notebooks[which];
    // Pages a section owns are sent home by the /app layout (requireRoute) in a notebook without it.
    if (notebookModel(info.sections).routeOwner(route)) return;
    try {
      await runLoad(info, ids, route, load);
    } catch (e) {
      // /app/teams and /app/departments only redirect to /app/groups.
      if (isRedirect(e)) return;
      throw e;
    }
  });
});
