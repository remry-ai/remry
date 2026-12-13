// Backups: this computer's hourly snapshots, and cloud backups (encrypted copies kept elsewhere;
// $shared/backup/cloud.server.ts). The license comes from the /app layout.

import { trpc } from '$shared/trpc/client';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch }) => {
  const status = await trpc(fetch).backupCloud.status.query();
  return { cloud: status.ok ? status.value : null };
};
