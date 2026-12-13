<script lang="ts">
  // Backups: hourly snapshots stay on this computer; cloud backups keep an encrypted copy
  // somewhere else (Remry's hosted backups, the user's own S3 bucket, or a folder on another
  // drive). Setting up, the passphrase and turning off happen only here, never through a tool.
  import type { PageData } from './$types';
  import { invalidateAll } from '$app/navigation';
  import { trpc } from '$shared/trpc/client';
  import PageHeader from '$lib/ui/PageHeader.svelte';
  import Field from '$lib/ui/Field.svelte';
  import ConfirmButton from '$lib/ui/ConfirmButton.svelte';
  import DisclosureButton from '$lib/ui/DisclosureButton.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import ProIcon from '$lib/ui/ProIcon.svelte';
  import { submit, submitOrThrow } from '$lib/ui/submit';
  import { switchNotebook } from '$lib/notebook/switch';
  import { isProActive } from '$shared/types/license';
  import {
    CLOUD_DESTINATION_KINDS, CLOUD_DESTINATION_LABELS, TIGRIS_ENDPOINT,
    type CloudDestinationKind, type CloudDownload, type CloudNotebookSummary
  } from '$shared/types/cloud-backup';

  const { data }: { data: PageData } = $props();
  const cloud = $derived(data.cloud);
  const pro = $derived(isProActive(data.license));

  const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString() : '');

  // Setting up.
  let kind = $state<CloudDestinationKind>('hosted');
  let endpoint = $state(TIGRIS_ENDPOINT);
  let bucket = $state('');
  let region = $state('auto');
  let prefix = $state('remry/');
  let accessKeyId = $state('');
  let secretAccessKey = $state('');
  let folder = $state('');
  let passphrase = $state('');
  let useRecovery = $state(false);
  let recoveryInput = $state('');
  let setupBusy = $state(false);
  let setupError = $state('');
  let newRecoveryKey = $state('');
  let joined = $state(false);

  const destination = () =>
    kind === 'hosted' ? { kind }
      : kind === 's3' ? { kind, endpoint: endpoint.trim(), bucket: bucket.trim(), region: region.trim() || 'auto', prefix: prefix.trim(), accessKeyId: accessKeyId.trim(), secretAccessKey: secretAccessKey.trim() }
      : { kind, path: folder.trim() };

  const setUp = async () => {
    setupBusy = true;
    setupError = '';
    const outcome = await submit(() => trpc().backupCloud.setUp.mutate({
      destination: destination(),
      ...(useRecovery ? { recoveryKey: recoveryInput } : { passphrase })
    }));
    setupBusy = false;
    if (!outcome.ok) {
      setupError = outcome.error;
      return;
    }
    passphrase = '';
    recoveryInput = '';
    secretAccessKey = '';
    newRecoveryKey = outcome.value.recoveryKey ?? '';
    joined = !outcome.value.created;
    await invalidateAll();
  };

  let copied = $state(false);
  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(newRecoveryKey);
      copied = true;
    } catch {
      copied = false;
    }
  };

  // Once set up.
  let backingUp = $state(false);
  let backupError = $state('');
  let backupNote = $state('');
  const backUpNow = async () => {
    backingUp = true;
    backupError = '';
    backupNote = '';
    const outcome = await submit(() => trpc().backupCloud.backUpNow.mutate());
    backingUp = false;
    if (!outcome.ok) backupError = outcome.error;
    else backupNote = outcome.value.paused ?? (outcome.value.uploaded.length ? `Uploaded ${outcome.value.uploaded.length} snapshot(s).` : 'Nothing changed since the last upload.');
    await invalidateAll();
  };

  let changing = $state(false);
  let nextPassphrase = $state('');
  let passBusy = $state(false);
  let passError = $state('');
  let passDone = $state(false);
  const changePassphrase = async () => {
    passBusy = true;
    passError = '';
    const outcome = await submit(() => trpc().backupCloud.setPassphrase.mutate({ passphrase: nextPassphrase }));
    passBusy = false;
    if (!outcome.ok) {
      passError = outcome.error;
      return;
    }
    nextPassphrase = '';
    passDone = true;
  };

  const turnOff = async () => {
    await submitOrThrow(() => trpc().backupCloud.turnOff.mutate());
    newRecoveryKey = '';
    await invalidateAll();
  };

  // Restoring.
  let remote = $state<readonly CloudNotebookSummary[] | null>(null);
  let listing = $state(false);
  let listError = $state('');
  const loadRemote = async () => {
    listing = true;
    listError = '';
    const outcome = await submit(() => trpc().backupCloud.list.query());
    listing = false;
    if (!outcome.ok) listError = outcome.error;
    else remote = outcome.value;
  };

  let restoring = $state('');
  let restoreError = $state('');
  let restored = $state<CloudDownload | null>(null);
  const restore = async (n: CloudNotebookSummary) => {
    restoring = n.folder;
    restoreError = '';
    restored = null;
    const outcome = await submit(() => trpc().backupCloud.download.mutate({ folder: n.folder, snapshot: 'latest' }));
    restoring = '';
    if (!outcome.ok) restoreError = outcome.error;
    else restored = outcome.value;
    await loadRemote();
  };
</script>

<svelte:head><title>Backups</title></svelte:head>

<div class="page">
  <PageHeader title="Backups" description="Remry snapshots every notebook each hour on this computer. Cloud backups keep an encrypted copy somewhere else too, so a lost or broken computer doesn't take your notebooks with it." />

  <section class="card">
    <h4>On this computer</h4>
    <p class="text-2">Hourly snapshots in Remry's data folder: everything from the last two days, then one a day for a month, then one a week for six months. They're on the same disk as your notebooks.</p>
  </section>

  {#if newRecoveryKey}
    <section class="card recovery">
      <h4>Save your recovery key</h4>
      <p>If you forget your passphrase, this key is the only other way to open your backups. Remry shows it once and never stores it. Print it, or keep it in your password manager.</p>
      <p class="key"><code>{newRecoveryKey}</code></p>
      <div class="form-actions">
        <button type="button" class="btn" onclick={copyRecovery}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" class="btn primary" onclick={() => { newRecoveryKey = ''; }}>I've saved it</button>
      </div>
    </section>
  {/if}

  {#if cloud?.configured && cloud.destination}
    <section class="card">
      <p class="headline"><span class="badge success">On</span> Backing up to {cloud.destination.label}{#if cloud.destination.kind === 's3'}<span class="text-2">&nbsp;({cloud.destination.endpoint}/{cloud.destination.prefix})</span>{/if}</p>
      {#if joined}<p class="text-2">These backups were already there; this computer now adds its own.</p>{/if}
      <p class="text-2">Since {when(cloud.since)}. Each hour, the newest snapshot of every notebook that changed is encrypted here and uploaded; the destination keeps one a day for a month, then one a week for six months.</p>
      {#if cloud.paused}
        <p class="form-error">{cloud.paused} <a href="/app/license">License</a></p>
      {:else if cloud.lastRun}
        <p class:form-error={!cloud.lastRun.ok}>Last upload {when(cloud.lastRun.at)}: {cloud.lastRun.message}</p>
      {:else}
        <p class="text-2">The first upload is on its way.</p>
      {/if}
      {#if backupError}<p class="form-error">{backupError}</p>{/if}
      {#if backupNote}<p class="text-2">{backupNote}</p>{/if}
      <div class="form-actions">
        <button type="button" class="btn" disabled={backingUp || !!cloud.paused} aria-busy={backingUp} onclick={backUpNow}>{backingUp ? 'Uploading…' : 'Back up now'}</button>
        <ConfirmButton label="Turn off" confirmLabel="Turn off (uploaded backups stay)" variant="button" onConfirm={turnOff} />
      </div>
    </section>

    <section class="card">
      <h4 class="disclosure">
        <DisclosureButton expanded={changing} label="change the passphrase" onToggle={() => { changing = !changing; passDone = false; }}>Change the passphrase</DisclosureButton>
      </h4>
      {#if changing}
        <form onsubmit={(e) => { e.preventDefault(); changePassphrase(); }}>
          <Field label="New passphrase" hint="At least 10 characters. Your recovery key keeps working.">
            {#snippet children({ id })}
              <input {id} type="password" bind:value={nextPassphrase} autocomplete="new-password" />
            {/snippet}
          </Field>
          {#if passError}<p class="form-error">{passError}</p>{/if}
          {#if passDone}<p class="text-2">Changed. Use the new passphrase from now on.</p>{/if}
          <div class="form-actions">
            <button type="submit" class="btn" disabled={passBusy || !nextPassphrase} aria-busy={passBusy}>{passBusy ? 'Changing…' : 'Change'}</button>
          </div>
        </form>
      {/if}
    </section>

    <section class="card">
      <h4>Restore</h4>
      <p class="text-2">Bring a notebook back from the cloud backup, from this computer or another one that backs up there. A notebook this computer doesn't have comes back ready to open. One it has comes back as a local snapshot, which you restore with the app closed.</p>
      {#if listError}<p class="form-error">{listError}</p>{/if}
      {#if remote === null}
        <div class="form-actions">
          <button type="button" class="btn" disabled={listing} aria-busy={listing} onclick={loadRemote}>{listing ? 'Looking…' : 'Show what\'s backed up'}</button>
        </div>
      {:else if remote.length === 0}
        <EmptyState message="Nothing has been uploaded yet." />
      {:else}
        <ul class="list divided">
          {#each remote as n (n.folder)}
            <li class="list-row">
              <span class="grow">
                <strong>{n.name}</strong>
                <span class="text-2 text-sm">· {n.thisComputer ? 'this computer' : n.computer} · {n.snapshots.length} snapshot{n.snapshots.length === 1 ? '' : 's'}, newest {when(n.snapshots[0]?.createdAt)}</span>
              </span>
              <button type="button" class="btn sm" disabled={restoring !== ''} aria-busy={restoring === n.folder} onclick={() => restore(n)}>
                {restoring === n.folder ? 'Restoring…' : n.local ? 'Download' : 'Restore'}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if restoreError}<p class="form-error">{restoreError}</p>{/if}
      {#if restored?.into === 'notebook'}
        <p>Restored the notebook. <button type="button" class="btn link" onclick={() => switchNotebook(restored?.notebook ?? '')}>Open it</button></p>
      {:else if restored}
        <p>Downloaded snapshot {restored.snapshot}. To put it in place, quit Remry, then run <code>{restored.command}</code>. What it replaces is snapshotted first.</p>
      {/if}
    </section>
  {:else}
    <section class="card">
      <h4>Back up off this computer</h4>
      <form onsubmit={(e) => { e.preventDefault(); setUp(); }}>
        <Field label="Where">
          {#snippet children({ id })}
            <select {id} bind:value={kind}>
              {#each CLOUD_DESTINATION_KINDS as k (k)}
                <option value={k}>{CLOUD_DESTINATION_LABELS[k]}</option>
              {/each}
            </select>
          {/snippet}
        </Field>

        {#if kind === 'hosted'}
          <p class="text-2">Remry keeps your backups for you, encrypted before they leave this computer. Part of Remry Pro.<ProIcon show={!pro} /></p>
        {:else if kind === 's3'}
          <p class="text-2">Any S3-compatible storage: Tigris, AWS S3, Cloudflare R2, Backblaze B2. Make a bucket and an access key that can read and write it.</p>
          <div class="form-row">
            <Field label="Endpoint">
              {#snippet children({ id })}<input {id} type="text" bind:value={endpoint} spellcheck="false" autocomplete="off" />{/snippet}
            </Field>
            <Field label="Region" hint="auto for Tigris and R2">
              {#snippet children({ id })}<input {id} type="text" bind:value={region} spellcheck="false" autocomplete="off" />{/snippet}
            </Field>
          </div>
          <div class="form-row">
            <Field label="Bucket">
              {#snippet children({ id })}<input {id} type="text" bind:value={bucket} spellcheck="false" autocomplete="off" />{/snippet}
            </Field>
            <Field label="Folder in the bucket">
              {#snippet children({ id })}<input {id} type="text" bind:value={prefix} spellcheck="false" autocomplete="off" />{/snippet}
            </Field>
          </div>
          <div class="form-row">
            <Field label="Access key ID">
              {#snippet children({ id })}<input {id} type="text" bind:value={accessKeyId} spellcheck="false" autocomplete="off" />{/snippet}
            </Field>
            <Field label="Secret access key" hint="Kept in Remry's settings on this computer only.">
              {#snippet children({ id })}<input {id} type="password" bind:value={secretAccessKey} autocomplete="off" />{/snippet}
            </Field>
          </div>
        {:else}
          <Field label="Folder" hint="Its full path: an external drive, a network share, or a folder another backup app copies.">
            {#snippet children({ id })}<input {id} type="text" bind:value={folder} spellcheck="false" autocomplete="off" placeholder="/Volumes/Backup/Remry" />{/snippet}
          </Field>
        {/if}

        {#if useRecovery}
          <Field label="Recovery key" hint="To open backups already there, from another computer.">
            {#snippet children({ id })}<input {id} type="text" bind:value={recoveryInput} spellcheck="false" autocomplete="off" />{/snippet}
          </Field>
        {:else}
          <Field label="Passphrase" hint="At least 10 characters. You'll need it, or a recovery key shown next, to restore on another computer. If backups are already there, use their passphrase.">
            {#snippet children({ id })}<input {id} type="password" bind:value={passphrase} autocomplete="new-password" />{/snippet}
          </Field>
        {/if}
        <p><button type="button" class="btn link" onclick={() => { useRecovery = !useRecovery; }}>{useRecovery ? 'Use the passphrase instead' : 'Use a recovery key instead'}</button></p>

        {#if setupError}<p class="form-error">{setupError}</p>{/if}
        <div class="form-actions">
          <button type="submit" class="btn primary" disabled={setupBusy || (useRecovery ? !recoveryInput.trim() : !passphrase)} aria-busy={setupBusy}>
            {setupBusy ? 'Setting up…' : 'Turn on'}{#if !setupBusy && kind === 'hosted'}<ProIcon />{/if}
          </button>
        </div>
      </form>
    </section>
  {/if}
</div>

<style lang="scss">
  .card { max-width: 640px; margin-bottom: var(--sp-5); display: grid; gap: var(--sp-2); }
  .card p, .card h4 { margin: 0; }
  .headline { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
  .disclosure { margin: 0; }
  form { display: grid; gap: var(--sp-2); }
  input[type='text'], input[type='password'], select { width: 100%; }
  .key code { font-size: var(--fs-lg); letter-spacing: 0.05em; word-break: break-all; }
</style>
