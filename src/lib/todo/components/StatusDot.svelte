<script lang="ts">
  import type { TodoStatus } from '../utils';

  interface Props {
    readonly status: TodoStatus;
    readonly clickable?: boolean;
    readonly onclick?: () => void;
  }

  const { status, clickable = false, onclick }: Props = $props();

  // What a click does, said in the tooltip, so the circle reads as a control.
  const ACTION_LABELS: Readonly<Partial<Record<TodoStatus, string>>> = {
    PENDING: 'Start',
    ACTIVE: 'Mark done'
  };
  const action = $derived(ACTION_LABELS[status] ?? 'Advance status');
</script>

{#snippet mark()}
  <span class="box" data-status={status}>
    {#if status === 'COMPLETE'}
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.6 9.5 3.6" /></svg>
    {:else if status === 'CANCELLED'}
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 6h6" /></svg>
    {/if}
  </span>
{/snippet}

{#if clickable}
  <button type="button" class="status-toggle" title={action} aria-label={action} {onclick}>{@render mark()}</button>
{:else}
  <span class="status-toggle static">{@render mark()}</span>
{/if}

<style lang="scss">
  // Drawn like a checkbox: an empty box to do, an amber square inside it in progress, a green box
  // with a tick done, a grey one with a dash cancelled. A clickable one is larger, with a darker
  // ring that darkens again on hover, so it reads as something to press. Its box stays 18px so rows
  // don't move; on a touch screen the pressable area reaches past it.
  .status-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    border-radius: var(--r-sm);
  }
  .box {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    height: 12px;
    border-radius: var(--r-sm);
    border: 1.5px solid var(--border-strong);
    background: transparent;
    transition: border-color var(--ease), background var(--ease);
    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: var(--surface);
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    &[data-status='ACTIVE'] {
      border-color: var(--warning);
      &::after { content: ''; position: absolute; inset: 2px; border-radius: 1px; background: var(--warning); }
    }
    &[data-status='COMPLETE'] { background: var(--success); border-color: var(--success); }
    &[data-status='CANCELLED'] { background: var(--border-strong); border-color: var(--border-strong); }
  }
  button.status-toggle {
    cursor: pointer;
    transition: background var(--ease);
    .box { width: 15px; height: 15px; border-width: 2px; }
    .box[data-status='PENDING'] { border-color: var(--text-3); }
    &:hover { background: var(--surface-hover); }
    &:hover .box[data-status='PENDING'] { border-color: var(--accent); background: var(--accent-soft); }
    @media (hover: none) {
      &::before { content: ''; position: absolute; inset: -8px; }
    }
  }
</style>
