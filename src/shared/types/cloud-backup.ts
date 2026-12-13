// Cloud backups as the app, the CLI and Claude see them: where they go and how the last run went.
// Never carries a key, a passphrase or a bucket secret. Client-safe.

export const CLOUD_DESTINATION_KINDS = ['hosted', 's3', 'folder'] as const;
export type CloudDestinationKind = (typeof CLOUD_DESTINATION_KINDS)[number];

export const CLOUD_DESTINATION_LABELS: Readonly<Record<CloudDestinationKind, string>> = {
  hosted: 'Remry backups',
  s3: 'Your own bucket',
  folder: 'A folder or drive'
};

/** Tigris, the default endpoint offered for your own bucket. */
export const TIGRIS_ENDPOINT = 'https://fly.storage.tigris.dev';

export interface CloudLastRun {
  /** ISO timestamp. */
  readonly at: string;
  readonly ok: boolean;
  /** What was uploaded, or why it failed. */
  readonly message: string;
}

export interface CloudDestinationSummary {
  readonly kind: CloudDestinationKind;
  /** Where, in words: "Remry's hosted backups", "the bucket my-backups", "the folder /Volumes/…". */
  readonly label: string;
  readonly endpoint?: string;
  readonly bucket?: string;
  readonly prefix?: string;
  readonly path?: string;
}

export interface CloudBackupStatus {
  readonly configured: boolean;
  readonly destination: CloudDestinationSummary | null;
  /** When this computer started backing up there (ISO). */
  readonly since: string | null;
  readonly lastRun: CloudLastRun | null;
  /** Hosted backups without an active license: uploads are paused, restores still work. */
  readonly paused: string | null;
}

export interface CloudSnapshotSummary {
  readonly id: string;
  /** ISO timestamp, from the id. */
  readonly createdAt: string;
}

export interface CloudNotebookSummary {
  /** Pass to backupCloud.download: names the notebook and the computer that backed it up. */
  readonly folder: string;
  readonly id: string;
  readonly name: string;
  readonly profile: string;
  /** The computer that backed it up. */
  readonly computer: string;
  /** Backed up by this computer. */
  readonly thisComputer: boolean;
  /** Whether this computer has a notebook with that id. */
  readonly local: boolean;
  /** What the newest snapshot holds: rows per table, and files. */
  readonly counts: Readonly<Record<string, number>>;
  readonly files: number;
  /** Newest first. */
  readonly snapshots: readonly CloudSnapshotSummary[];
}

export interface CloudDownload {
  readonly notebook: string;
  readonly snapshot: string;
  /** `notebook`: there was no such notebook here, so it was made from the backup and is ready to open.
   * `snapshot`: the notebook exists, so the backup is now one of its local snapshots, to restore with `command` while the app is closed. */
  readonly into: 'notebook' | 'snapshot';
  readonly command: string | null;
}
