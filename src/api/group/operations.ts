// Groups: teams, departments, families, friend groups, vendors, clients — any set
// of people, of a kind the notebook defines. Membership is many-to-many; adding
// someone to a group of an exclusive kind takes them out of their other group of
// that kind. A group can have an owner (`owner_id`, a person, no FK), the person on
// our side who looks after it; an archived owner reads as none.

import type { Registry } from '$shared/registry';
import { ok, err, type Result } from '$shared/utils';
import type { ArchiveFilter } from '$shared/types/enums';
import type { GroupDetail, GroupMemberEntry, GroupOwner, GroupSummary, GroupWithMembers, OwnedGroup, PersonGroup } from '$shared/types/groups';
import { entityPath } from '$shared/utils/entity';
import { planEntityCleanup, removeFiles } from '$api/_entity-cleanup';
import { archiveWhere, ensureAllWritable, ensureWritable, ACTIVE } from '$api/_archive';
import { getGroupKind } from '$api/group-kind/operations';
import { duplicateNameError, findGroupNamed } from '$api/_duplicates';

type Reg = Pick<Registry, 'prisma'>;

const notFound = (id: string): Error => new Error(`Group ${id} not found. Find ids with group.list.`);

interface GroupRow {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly description: string | null;
  readonly ownerId: string | null;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
  readonly groupKind: { readonly name: string; readonly external: boolean };
  readonly _count: { readonly members: number };
}

const SUMMARY = {
  groupKind: { select: { name: true, external: true } },
  _count: { select: { members: { where: { person: ACTIVE } } } }
} as const;

type Owners = ReadonlyMap<string, GroupOwner>;

/** The active owners of these groups, by id: an archived or missing person reads as no owner. */
const loadOwners = async (reg: Reg, rows: readonly { readonly ownerId: string | null }[]): Promise<Owners> => {
  const ids = [...new Set(rows.flatMap((r) => (r.ownerId ? [r.ownerId] : [])))];
  if (ids.length === 0) return new Map();
  const people = await reg.prisma.person.findMany({ where: { id: { in: ids }, ...ACTIVE }, select: { id: true, name: true } });
  return new Map(people.map((p) => [p.id, { id: p.id, name: p.name }]));
};

const toSummary = (row: GroupRow, owners: Owners): GroupSummary => ({
  id: row.id,
  kind: row.kind,
  kindName: row.groupKind.name,
  external: row.groupKind.external,
  name: row.name,
  description: row.description,
  owner: (row.ownerId && owners.get(row.ownerId)) || null,
  memberCount: row._count.members,
  path: entityPath('GROUP', row.id),
  archivedAt: row.archivedAt,
  createdAt: row.createdAt
});

const MEMBERS = { include: { person: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' as const } };

const toMember = (m: { readonly id: string; readonly personId: string; readonly person: { readonly name: string } }): GroupMemberEntry => ({
  id: m.id,
  personId: m.personId,
  personName: m.person.name
});

// ----- Queries -----

export interface GroupFilters {
  readonly kind?: string;
  readonly archived?: ArchiveFilter;
}

const ORDER = [{ groupKind: { sortOrder: 'asc' as const } }, { name: 'asc' as const }];

export const listGroups = async (reg: Reg, filters: GroupFilters = {}): Promise<Result<readonly GroupSummary[]>> => {
  const rows = await reg.prisma.group.findMany({
    where: { ...archiveWhere(filters.archived), ...(filters.kind !== undefined && { kind: filters.kind }) },
    orderBy: ORDER,
    include: SUMMARY
  });
  const owners = await loadOwners(reg, rows);
  return ok(rows.map((r) => toSummary(r, owners)));
};

/** For the People page: archived people are left out of member lists. */
export const listGroupsWithMembers = async (reg: Reg, filters: GroupFilters = {}): Promise<Result<readonly GroupWithMembers[]>> => {
  const rows = await reg.prisma.group.findMany({
    where: { ...archiveWhere(filters.archived), ...(filters.kind !== undefined && { kind: filters.kind }) },
    orderBy: ORDER,
    include: { ...SUMMARY, members: { ...MEMBERS, where: { person: ACTIVE } } }
  });
  const owners = await loadOwners(reg, rows);
  return ok(rows.map((r) => ({ ...toSummary(r, owners), members: r.members.map(toMember) })));
};

export const getGroup = async (reg: Reg, id: string): Promise<Result<GroupDetail>> => {
  const row = await reg.prisma.group.findUnique({
    where: { id },
    include: { ...SUMMARY, groupKind: { select: { name: true, exclusive: true, external: true } }, members: { ...MEMBERS, where: { person: ACTIVE } } }
  });
  if (!row) return err(notFound(id));
  const owners = await loadOwners(reg, [row]);
  return ok({ ...toSummary(row, owners), exclusive: row.groupKind.exclusive, updatedAt: row.updatedAt, members: row.members.map(toMember) });
};

/** A person's groups, by kind order then name. */
export const listPersonGroups = async (reg: Reg, personId: string): Promise<readonly PersonGroup[]> => {
  const rows = await reg.prisma.groupMember.findMany({
    where: { personId, group: ACTIVE },
    include: { group: { select: { id: true, name: true, kind: true, groupKind: { select: { name: true, sortOrder: true } } } } }
  });
  return rows
    .map((r) => ({ ...r.group, sortOrder: r.group.groupKind.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((g) => ({ id: g.id, name: g.name, kind: g.kind, kindName: g.groupKind.name, path: entityPath('GROUP', g.id) }));
};

/** The active groups a person owns, by kind order then name. */
export const listOwnedGroups = async (reg: Reg, personId: string): Promise<readonly OwnedGroup[]> => {
  const rows = await reg.prisma.group.findMany({
    where: { ownerId: personId, ...ACTIVE },
    orderBy: ORDER,
    select: { id: true, name: true, kind: true, groupKind: { select: { name: true, external: true } } }
  });
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    kindName: g.groupKind.name,
    external: g.groupKind.external,
    path: entityPath('GROUP', g.id)
  }));
};

// ----- Mutations -----

/** An owner must be a person who exists and isn't archived. */
const checkOwner = async (reg: Reg, ownerId: string): Promise<Result<void>> => {
  const person = await reg.prisma.person.findUnique({ where: { id: ownerId }, select: { name: true, archivedAt: true } });
  if (!person) return err(new Error(`Person ${ownerId} not found, so they can't own the group. Find ids with person.list.`));
  if (person.archivedAt) return err(new Error(`${person.name} is archived, so they can't own a group. Unarchive them or pick someone else.`));
  return ok(undefined);
};

export interface CreateGroupInput {
  readonly kind: string;
  readonly name: string;
  readonly description?: string;
  /** The person on our side who owns it. */
  readonly ownerId?: string;
  /** Create it even though one with this name exists (a namesake). */
  readonly allowDuplicate?: boolean;
}

export const createGroup = async (reg: Reg, input: CreateGroupInput): Promise<Result<{ readonly id: string; readonly path: string }>> => {
  const kind = await getGroupKind(reg, input.kind);
  if (!kind.ok) return err(kind.error);
  if (!input.allowDuplicate) {
    const existing = await findGroupNamed(reg, kind.value.key, input.name);
    if (existing) return err(duplicateNameError(kind.value.name, 'group.update', existing));
  }
  if (input.ownerId !== undefined) {
    const owner = await checkOwner(reg, input.ownerId);
    if (!owner.ok) return err(owner.error);
  }
  const row = await reg.prisma.group.create({
    data: { kind: kind.value.key, name: input.name, description: input.description, ownerId: input.ownerId }
  });
  return ok({ id: row.id, path: entityPath('GROUP', row.id) });
};

export interface UpdateGroupInput {
  readonly name?: string;
  readonly description?: string | null;
  /** The person on our side who owns it; null clears it. */
  readonly ownerId?: string | null;
  /** Moving to an exclusive kind is refused while a member is already in another group of it. */
  readonly kind?: string;
}

export const updateGroup = async (reg: Reg, id: string, input: UpdateGroupInput): Promise<Result<{ readonly id: string; readonly path: string }>> => {
  const existing = await reg.prisma.group.findUnique({ where: { id }, select: { kind: true } });
  if (!existing) return err(notFound(id));
  const writable = await ensureWritable(reg, 'GROUP', id);
  if (!writable.ok) return err(writable.error);

  if (input.kind !== undefined && input.kind !== existing.kind) {
    const kind = await getGroupKind(reg, input.kind);
    if (!kind.ok) return err(kind.error);
    if (kind.value.exclusive) {
      const clash = await reg.prisma.groupMember.findFirst({
        where: { group: { kind: kind.value.key, id: { not: id } }, person: { groupMemberships: { some: { groupId: id } } } },
        select: { person: { select: { name: true } }, group: { select: { name: true } } }
      });
      if (clash) {
        return err(new Error(`${clash.person.name} is already in ${clash.group.name}, and a person is in one ${kind.value.name.toLowerCase()} at most.`));
      }
    }
  }

  if (input.ownerId) {
    const owner = await checkOwner(reg, input.ownerId);
    if (!owner.ok) return err(owner.error);
  }

  await reg.prisma.group.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.ownerId !== undefined && { ownerId: input.ownerId }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.kind !== undefined && { kind: input.kind })
    }
  });
  return ok({ id, path: entityPath('GROUP', id) });
};

/** Also deletes what's attached to the group and its relations, and clears it as an owner. */
export const deleteGroup = async (
  reg: Pick<Registry, 'prisma' | 'storage' | 'logger' | 'now'>,
  id: string
): Promise<Result<{ readonly deleted: true }>> => {
  if (!(await reg.prisma.group.findUnique({ where: { id }, select: { id: true } }))) return err(notFound(id));
  const cleanup = await planEntityCleanup(reg, 'GROUP', id);
  await reg.prisma.$transaction([...cleanup.ops, reg.prisma.group.delete({ where: { id } })]);
  await removeFiles(reg, cleanup);
  return ok({ deleted: true as const });
};

// ----- Membership -----

export const listGroupMembers = async (reg: Reg, groupId: string): Promise<Result<readonly GroupMemberEntry[]>> => {
  if (!(await reg.prisma.group.findUnique({ where: { id: groupId }, select: { id: true } }))) return err(notFound(groupId));
  const members = await reg.prisma.groupMember.findMany({ where: { groupId, person: ACTIVE }, ...MEMBERS });
  return ok(members.map(toMember));
};

/** In an exclusive kind, the person leaves their other group of that kind (returned as `replaced`). */
export const addGroupMember = async (
  reg: Reg,
  groupId: string,
  personId: string
): Promise<Result<{ readonly id: string; readonly replaced: readonly string[] }>> => {
  const group = await reg.prisma.group.findUnique({ where: { id: groupId }, select: { kind: true, groupKind: { select: { exclusive: true } } } });
  if (!group) return err(notFound(groupId));
  if (!(await reg.prisma.person.findUnique({ where: { id: personId }, select: { id: true } }))) {
    return err(new Error(`Person ${personId} not found. Find ids with person.list.`));
  }
  const writable = await ensureAllWritable(reg, [['GROUP', groupId], ['PERSON', personId]]);
  if (!writable.ok) return err(writable.error);

  const others = group.groupKind.exclusive
    ? await reg.prisma.groupMember.findMany({
      where: { personId, groupId: { not: groupId }, group: { kind: group.kind } },
      select: { id: true, group: { select: { name: true } } }
    })
    : [];
  const [, member] = await reg.prisma.$transaction([
    reg.prisma.groupMember.deleteMany({ where: { id: { in: others.map((o) => o.id) } } }),
    reg.prisma.groupMember.upsert({
      where: { groupId_personId: { groupId, personId } },
      create: { groupId, personId },
      update: {}
    })
  ]);
  return ok({ id: member.id, replaced: others.map((o) => o.group.name) });
};

export const removeGroupMember = async (reg: Reg, groupId: string, personId: string): Promise<Result<{ readonly deleted: true }>> => {
  if (!(await reg.prisma.group.findUnique({ where: { id: groupId }, select: { id: true } }))) return err(notFound(groupId));
  const writable = await ensureAllWritable(reg, [['GROUP', groupId], ['PERSON', personId]]);
  if (!writable.ok) return err(writable.error);
  await reg.prisma.groupMember.deleteMany({ where: { groupId, personId } });
  return ok({ deleted: true as const });
};
