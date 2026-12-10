// Outside companies: groups of an external kind (the org module's Vendor and Client),
// whose members are contacts there, and a group's owner, the person on our side who
// looks after it.

import { describe, it, expect } from 'vitest';
import { appRouter } from '../../src/shared/trpc/router';
import { createCallerFactory } from '../../src/shared/trpc/init';
import { createNotebookContext } from '../../src/shared/trpc/context.server';
import { resolveCurrentNotebook } from '../../src/shared/notebooks/current.server';
import { TEST_NOTEBOOK } from './test-notebooks';

const caller = async () => {
  const notebook = await resolveCurrentNotebook({ explicit: TEST_NOTEBOOK });
  if (!notebook.ok) throw notebook.error;
  return createCallerFactory(appRouter)(await createNotebookContext(notebook.value));
};

interface Outcome<T> {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: unknown;
}

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok || outcome.value === undefined) throw new Error(`setup failed: ${JSON.stringify(outcome.error)}`);
  return outcome.value;
};

const message = (outcome: Outcome<unknown>): string => {
  expect(outcome.ok).toBe(false);
  return outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
};

describe('outside companies', () => {
  it('seeds Vendor and Client as external kinds, and lets a kind be made external', async () => {
    const api = await caller();
    const kinds = value(await api.groupKind.list());
    expect(kinds.filter((k) => k.external).map((k) => k.key)).toEqual(['VENDOR', 'CLIENT']);
    expect(kinds.find((k) => k.key === 'TEAM')?.external).toBe(false);

    const partner = value(await api.groupKind.create({ key: 'PARTNER', name: 'Partner', external: true }));
    expect(partner.external).toBe(true);
    expect(value(await api.groupKind.update({ key: 'PARTNER', external: false })).external).toBe(false);
  });

  it('keeps a vendor with its owner and contacts', async () => {
    const api = await caller();
    const dana = value(await api.person.create({ name: 'Dana Owner' }));
    const sam = value(await api.person.create({ name: 'Sam at Acme' }));
    const acme = value(await api.group.create({ kind: 'VENDOR', name: 'Acme', ownerId: dana.id }));
    value(await api.group.addMember({ groupId: acme.id, personId: sam.id }));

    const group = value(await api.group.get({ id: acme.id }));
    expect(group.external).toBe(true);
    expect(group.owner).toEqual({ id: dana.id, name: 'Dana Owner' });
    expect(group.members.map((m) => m.personName)).toEqual(['Sam at Acme']);

    const owned = value(await api.person.get({ id: dana.id })).ownedGroups;
    expect(owned.map((g) => [g.name, g.kindName, g.external])).toEqual([['Acme', 'Vendor', true]]);

    value(await api.group.update({ id: acme.id, ownerId: null }));
    expect(value(await api.group.get({ id: acme.id })).owner).toBeNull();
  });

  it('refuses an owner who is missing or archived', async () => {
    const api = await caller();
    expect(message(await api.group.create({ kind: 'CLIENT', name: 'Globex', ownerId: 'nobody' }))).toMatch(/not found/);
    const gone = value(await api.person.create({ name: 'Archived Owner' }));
    value(await api.entity.archive({ entityType: 'PERSON', id: gone.id }));
    expect(message(await api.group.create({ kind: 'CLIENT', name: 'Globex', ownerId: gone.id }))).toMatch(/archived/);
  });

  it('clears the owner when the person is deleted', async () => {
    const api = await caller();
    const lee = value(await api.person.create({ name: 'Lee Leaving' }));
    const initech = value(await api.group.create({ kind: 'CLIENT', name: 'Initech', ownerId: lee.id }));
    value(await api.entity.delete({ entityType: 'PERSON', id: lee.id }));
    expect(value(await api.group.get({ id: initech.id })).owner).toBeNull();
  });
});
