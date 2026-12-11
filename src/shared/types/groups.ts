// Groups: any set of people, of a kind each notebook defines (Team, Department,
// Family, Friends, Vendor, Service). A kind can be exclusive: a person is in at most one group
// of that kind (a department). A kind can be external: its groups are outside
// companies (vendors, clients) and their members contacts there, kept off the org
// chart. A group can have an owner, the person on our side who looks after it.
// Shared by the server and the client.

export interface GroupKindDefinition {
  readonly key: string;
  readonly name: string;
  readonly plural: string;
  readonly exclusive: boolean;
  /** Its groups are outside companies (vendors, clients); their members are contacts, not part of the org. */
  readonly external: boolean;
  readonly sortOrder: number;
}

export interface GroupKindSummary extends GroupKindDefinition {
  readonly groupCount: number;
}

/** Kind keys look like TEAM or BOOK_CLUB. */
export const GROUP_KIND_KEY = /^[A-Z][A-Z0-9_]{0,39}$/;

export const GROUP_KIND_KEY_RULE = 'capital letters, digits and underscores, starting with a letter (like TEAM or BOOK_CLUB), at most 40';

export interface GroupSummary {
  readonly id: string;
  readonly kind: string;
  readonly kindName: string;
  /** The kind is external (a vendor, a client). */
  readonly external: boolean;
  readonly name: string;
  readonly description: string | null;
  /** The person on our side who owns it; null when none, or when they're archived. */
  readonly owner: GroupOwner | null;
  readonly memberCount: number;
  readonly path: string;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
}

export interface GroupOwner {
  readonly id: string;
  readonly name: string;
}

export interface GroupMemberEntry {
  readonly id: string;
  readonly personId: string;
  readonly personName: string;
}

export interface GroupDetail extends GroupSummary {
  readonly exclusive: boolean;
  readonly updatedAt: Date;
  readonly members: readonly GroupMemberEntry[];
}

export interface GroupWithMembers extends GroupSummary {
  readonly members: readonly GroupMemberEntry[];
}

/** A person's membership, with the group's kind. */
export interface PersonGroup {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly kindName: string;
  readonly path: string;
}

/** A group a person owns (a vendor they manage, an account they own). */
export interface OwnedGroup extends PersonGroup {
  readonly external: boolean;
}
