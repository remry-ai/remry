// The Latest updates panel's restore button: only on todos that aren't pending, and it saves PENDING.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { RecentUpdate } from '$shared/types/home';

const { mutate, invalidateAll } = vi.hoisted(() => ({ mutate: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll }));
vi.mock('$lib/ui/default-branding', () => ({ defaultBranding: () => null }));
vi.mock('$shared/trpc/client', () => ({ trpc: () => ({ todo: { update: { mutate } } }) }));

const { default: RecentUpdates } = await import('../components/RecentUpdates.svelte');

const update = (id: string, extra: Partial<RecentUpdate>): RecentUpdate => ({
  kind: 'TODO', id, title: id, parentLabel: null, parentHref: null, href: '/app', at: new Date(), isNew: false, ...extra
});

describe('RecentUpdates', () => {
  let panel: ReturnType<typeof mount> | null = null;
  afterEach(() => {
    if (panel) unmount(panel);
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  const show = (): readonly HTMLButtonElement[] => {
    panel = mount(RecentUpdates, {
      target: document.body,
      props: { updates: [
        update('done', { todoStatus: 'COMPLETE' }),
        update('started', { todoStatus: 'ACTIVE' }),
        update('waiting', { todoStatus: 'PENDING' }),
        update('project', { kind: 'PROJECT' })
      ] }
    });
    flushSync();
    return [...document.querySelectorAll<HTMLButtonElement>('button')];
  };

  it('restores a todo that is not pending', async () => {
    mutate.mockResolvedValue({ ok: true, value: { id: 'done' } });
    const buttons = show();
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Restore todo done to pending', 'Restore todo started to pending']);
    buttons[0]?.click();
    await vi.waitFor(() => expect(invalidateAll).toHaveBeenCalled());
    expect(mutate).toHaveBeenCalledWith({ id: 'done', status: 'PENDING' });
  });

  it('shows why a restore failed', async () => {
    mutate.mockResolvedValue({ ok: false, error: { message: 'Todo not found' } });
    show()[0]?.click();
    await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toBe('Todo not found'));
    expect(invalidateAll).not.toHaveBeenCalled();
  });
});
