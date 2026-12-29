import type { Registry } from '$shared/registry';
import { seedsForSections } from '$shared/modules/model';
import { seedGroupKinds } from '$api/group-kind/operations';
import { seedPersonRelationKinds } from '$api/person-relation-kind/operations';

/** Adds the group and relation kinds People sections need; ones the notebook has are left as they are. */
export const seedSections = async (reg: Pick<Registry, 'prisma'>, keys: readonly string[]): Promise<void> => {
  const seeds = seedsForSections(keys);
  await seedGroupKinds(reg, seeds.groupKinds);
  await seedPersonRelationKinds(reg, seeds.personRelationKinds);
};
