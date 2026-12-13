# Backups — `scripts/backup/`

`bun run backup` (or `remry backup`) snapshots each notebook whose data changed into `Backups/<notebook id>/`: a consistent `VACUUM INTO` copy of its database, its files (unchanged ones hard-linked from the previous snapshot), and a `manifest.json` naming the notebook. `--notebook <id>` works on one, with `run`, `list` or `restore`.

- **Hourly, wherever Remry runs** (`schedule.ts`): the MCP server and the desktop app's server each check every 5 minutes and snapshot changed notebooks once an hour. A lock file (`Backups/.lock`, taken over after 15 minutes) lets one process do it, and `Backups/.last-run` makes the others skip the hour. A manual run takes the lock too, and says so when another process holds it.
- `bun run backup install` (macOS, `launchd.ts`) adds an hourly LaunchAgent, `dev.jweatherby.remry.backup`, for backups while nothing else runs, sharing the same hour and lock; `uninstall` removes it. From the release binary it runs `App/current/remry backup`, so it survives updates. Log: `~/Library/Logs/Remry/backup.log`.
- `bun run backup --force --reason "<why>"` snapshots regardless. Do it before bulk or destructive changes.
- `bun run backup list` shows snapshots with counts, per notebook.
- `bun run backup restore <id|latest> --notebook <id>` (`restore.ts`) refuses while the app runs (7369 or 5173, `port.ts`), checks the snapshot's integrity, snapshots the current data first, then restores and migrates forward. `--notebook` may be left out only when there's one notebook.
- **Retention** (`retention.ts`), per notebook: everything from the last 48 hours, then one a day for 30 days, then one a week for 26 weeks, and always the 3 newest.
- Snapshots stay on the same disk, so they don't protect against disk failure; Time Machine does, and it backs up Application Support.

## Cloud backups

Encrypted copies of the snapshots kept off the computer, opt-in (`src/shared/backup/`; the app's Backups page, `/app/backups`, in the notebook menu). Off until the user sets them up there: `backupCloud.setUp`, `setPassphrase` and `turnOff` are app-only (`APP_ONLY`), so a passphrase or a bucket's secret never passes through a tool. Claude gets `backupCloud.status`, `backUpNow`, `list` and `download`.

- **Destinations** (`targets/`, one `BackupTarget` interface): Remry's hosted backups (Remry Pro, `hosted.server.ts`), the user's own S3-compatible bucket (`s3.server.ts`, requests signed in `s3.ts` with no SDK; Tigris is the default endpoint, R2, B2, AWS and MinIO work too), or a folder (`folder.server.ts`: an external drive or network share, no network).
- **Encryption** (`crypto.ts`): AES-256-GCM under a random data key, each object bound to its name. `keys.json` in the destination holds the data key wrapped by the passphrase (scrypt) and by a recovery key, shown once on setup and never stored. Setting up where `keys.json` already exists joins those backups with their passphrase or recovery key: how a new computer restores. The unwrapped key and the destination (with a bucket's secret) are `cloudBackup` in `settings.json` (`cloud-config.server.ts`), so uploads run unattended.
- **Layout** (`cloud-plan.ts`, pure): `objects/<hmac>` (each file's contents, stored once across snapshots), `snapshots/<folder>/<id>.db` (gzipped database) and `.manifest` (written last, so a snapshot counts only once whole). A folder is an HMAC of this computer's random id and the notebook's id: names reveal nothing, and two computers never mix notebooks (every first notebook is called `notebook`).
- **Uploads** (`uploadToCloud`): after the hourly snapshot, under the same lock (`schedule.ts`), each notebook's newest snapshot not there yet. File hashes are cached per notebook (`Backups/<id>/.cloud-hashes.json`), so only changed files are read. Back up now (`snapshotAndUpload`) snapshots changed notebooks first. The last run's outcome is kept for the page.
- **Retention there** (`REMOTE_RETENTION`): one a day for 30 days, one a week for 26 weeks, always the 3 newest. After pruning, file objects no manifest refers to are removed, and leftovers of an upload cut short, each only once a day old, so another computer mid-upload loses nothing.
- **Restoring** (`downloadFromCloud`): a notebook this computer lacks is written into `Notebooks/<id>` (its `notebook.json` last) and opens straight away; one it has becomes a local snapshot, restored with `remry backup restore <id>` while the app is closed. Every piece is checked: GCM tags, the database's SHA-256 against the manifest, SQLite's integrity check, file hashes.

### Hosted backups

Remry's seller runs one Tigris bucket. jweatherby.dev's `api/remry/backup` (outside this repo) checks the license key (the same Ed25519 check and revoked list as `verify.server.ts`) and answers `POST { license, action, … }` with JSON:

- `{ action: 'sign', method: 'PUT' | 'GET' | 'DELETE', names: string[] }` (up to 100) → `{ urls: string[] }`, presigned for `licenses/<license id>/<name>`, valid a few minutes. PUT needs an active license and refuses past the quota (10 GB a license); GET and DELETE work for a lapsed one, so a user can always get their data back.
- `{ action: 'list', prefix, cursor? }` → `{ objects: [{ name, size, modifiedAt }], cursor: string | null }`, names relative to the license's folder.
- An error is a non-2xx status with `{ error: "<what to do>" }`, shown to the user as it is.

The app sends nothing else: the objects go to the signed URLs, already encrypted. Storage runs to about 1–3 GB a user (about $0.02–0.06 a month on Tigris).
