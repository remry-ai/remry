// Who on the org map is an outside contact: someone at a vendor or client (a group of an
// external kind) and nowhere in the org itself. They're listed under Outside, not as roots
// of the reporting lines. Pure.

export interface OutsidePerson {
  readonly id: string;
  readonly leadId: string | null;
}

export interface OutsideGroup {
  readonly external: boolean;
  readonly members: readonly { readonly personId: string }[];
}

/**
 * The ids of people in at least one external group who are in no internal group (a team,
 * a department), have no lead and lead no one: anyone with a place in the org stays on the chart.
 */
export const outsideContactIds = (persons: readonly OutsidePerson[], groups: readonly OutsideGroup[]): ReadonlySet<string> => {
  const external = new Set<string>();
  const internal = new Set<string>();
  for (const group of groups) {
    for (const m of group.members) (group.external ? external : internal).add(m.personId);
  }
  // Someone set as their own lead has none (as on the chart).
  const leadOf = (p: OutsidePerson): string | null => (p.leadId === p.id ? null : p.leadId);
  const leads = new Set(persons.flatMap((p) => leadOf(p) ?? []));
  return new Set(
    persons
      .filter((p) => external.has(p.id) && !internal.has(p.id) && !leadOf(p) && !leads.has(p.id))
      .map((p) => p.id)
  );
};
