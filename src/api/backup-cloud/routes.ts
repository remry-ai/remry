import { z } from 'zod';
import { router, procedure } from '$shared/trpc/init';
import { withBackupLock } from '$shared/backup/lock.server';
import {
  changePassphrase, cloudStatus, connectCloud, disconnectCloud, downloadFromCloud, listCloud, snapshotAndUpload
} from '$shared/backup/cloud.server';
import type { CloudDestination } from '$shared/backup/cloud-config.server';
import { MIN_PASSPHRASE } from '$shared/backup/crypto';
import { TIGRIS_ENDPOINT } from '$shared/types/cloud-backup';
import { ok, err, type Result } from '$shared/utils/result';
import { gated } from '$api/_license';

// Cloud backups belong to the computer, not a notebook: encrypted copies of every notebook's
// snapshots, sent to Remry's hosted backups (Remry Pro), the user's own S3 bucket, or a folder
// ($shared/backup/cloud.server.ts). Setting them up, the passphrase and turning them off are
// the app's (APP_ONLY in cli/api.ts): a passphrase or a bucket's secret never passes through a tool.

const destination = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hosted') }),
  z.object({
    kind: z.literal('s3'),
    endpoint: z.string().trim().url().refine((u) => u.startsWith('https://') || /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(u), 'Use an https:// endpoint')
      .default(TIGRIS_ENDPOINT),
    bucket: z.string().trim().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'Bucket names are lower-case letters, digits, dots and dashes'),
    region: z.string().trim().min(1).max(40).default('auto'),
    prefix: z.string().trim().max(100).regex(/^([A-Za-z0-9][A-Za-z0-9._-]*\/)*$/, 'A prefix is folder names each ending in /, like remry/').default('remry/'),
    accessKeyId: z.string().trim().min(1).max(200),
    secretAccessKey: z.string().trim().min(1).max(200)
  }),
  z.object({ kind: z.literal('folder'), path: z.string().trim().min(1).max(1000).refine((p) => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p), 'Give the folder\'s full path') })
]);

/** Uploads in the background after setup, so the page doesn't wait on the first one. */
const uploadSoon = (): void => {
  void withBackupLock(() => snapshotAndUpload()).catch(() => undefined);
};

const lockedOut = (): Result<never> => err(new Error('Another Remry process is taking or uploading backups. Try again in a minute.'));

export const backupCloudRouter = router({
  status: procedure
    .meta({ description: 'Whether this computer backs its notebooks up off the computer (encrypted), where to, and how the last upload went.' })
    .query(async () => ok(await cloudStatus())),

  setUp: procedure
    .meta({ description: 'Starts encrypted cloud backups to Remry\'s hosted backups (Remry Pro), your own S3 bucket, or a folder, with a passphrase; or joins backups already there with their passphrase or recovery key.' })
    .input(z.object({
      destination,
      passphrase: z.string().min(1).max(500).optional().describe(`At least ${MIN_PASSPHRASE} characters for new backups.`),
      recoveryKey: z.string().max(100).optional()
    }))
    .mutation(async ({ ctx, input }) => {
      const run = async () => {
        const connected = await connectCloud({ ...input, destination: input.destination as CloudDestination });
        if (connected.ok) uploadSoon();
        return connected;
      };
      return input.destination.kind === 'hosted' ? gated(ctx, 'cloud-backup', run) : run();
    }),

  setPassphrase: procedure
    .meta({ description: 'Changes the cloud backups\' passphrase. The recovery key stays the same.' })
    .input(z.object({ passphrase: z.string().min(1).max(500) }))
    .mutation(({ input }) => changePassphrase(input.passphrase)),

  turnOff: procedure
    .meta({ description: 'Stops cloud backups on this computer. What was uploaded stays there.' })
    .mutation(() => disconnectCloud()),

  backUpNow: procedure
    .meta({ description: 'Snapshots every notebook that changed and uploads it to the cloud backup now, instead of waiting for the hourly one.' })
    .mutation(async () => (await withBackupLock(() => snapshotAndUpload())) ?? lockedOut()),

  list: procedure
    .meta({ description: 'Lists the notebooks in the cloud backup, from every computer that uses it, each with its snapshots, newest first.' })
    .query(() => listCloud()),

  download: procedure
    .meta({ description: 'Brings a notebook\'s snapshot back from the cloud backup: a notebook this computer lacks is made from it, ready to open; otherwise it becomes a local snapshot, restored with the command it returns while the app is closed.' })
    .input(z.object({
      folder: z.string().regex(/^[0-9a-f]{32}$/).describe('The notebook\'s `folder` from backupCloud.list.'),
      snapshot: z.string().max(40).default('latest').describe('A snapshot id from backupCloud.list, or latest.')
    }))
    .mutation(({ input }) => downloadFromCloud(input.folder, input.snapshot))
});
