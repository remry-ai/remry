// The New notebook form sends the name, pages and People sections picked in it to notebook.create, and no id.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushSync, mount, unmount, tick } from 'svelte';

const create = vi.fn((input: { readonly name: string; readonly pages: readonly string[]; readonly people: readonly string[] }) =>
  Promise.resolve({ ok: true, value: { id: 'family', name: input.name, pages: input.pages, people: { shown: input.people, hidden: [] }, createdAt: '2026-11-23T00:00:00.000Z' } }));

vi.mock('$shared/trpc/client', () => ({ trpc: () => ({ notebook: { create: { mutate: create } } }) }));

const { default: NotebookForm } = await import('../components/NotebookForm.svelte');

describe('NotebookForm', () => {
  let form: ReturnType<typeof mount> | null = null;

  afterEach(() => {
    if (form) unmount(form);
    form = null;
    document.body.innerHTML = '';
    create.mockClear();
  });

  const fill = (selector: string, value: string, event: string): void => {
    const field = document.body.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
    if (!field) throw new Error(`No ${selector}`);
    field.value = value;
    field.dispatchEvent(new Event(event, { bubbles: true }));
    flushSync();
  };

  const open = (): (() => void) => {
    const onSuccess = vi.fn();
    form = mount(NotebookForm, { target: document.body, props: { onSuccess } });
    fill('input[type="text"]', 'Family', 'input');
    return onSuccess;
  };

  const click = (el: Element | null | undefined): void => {
    if (!(el instanceof HTMLElement)) throw new Error('Nothing to click');
    el.click();
    flushSync();
  };
  const preset = (name: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);

  const save = async (onSuccess: () => void): Promise<void> => {
    document.body.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    for (let i = 0; i < 5; i++) await tick();
    expect(onSuccess).toHaveBeenCalledOnce();
  };

  it('creates a notebook with the Work setup unless others are picked', async () => {
    await save(open());
    expect(create).toHaveBeenCalledWith({ name: 'Family', pages: ['projects', 'goals'], people: ['ORG_CHART', 'DEPARTMENT', 'TEAM', 'VENDOR', 'CLIENT'] });
  });

  it('fills the form in from a preset, which can then be changed', async () => {
    const onSuccess = open();
    click(preset('Home'));
    expect(preset('Home')?.getAttribute('aria-pressed')).toBe('true');
    click(document.body.querySelector('input[name="goals"]'));
    click(document.body.querySelector('input[name="SERVICE"]'));
    click(document.body.querySelector('input[name="TEAM"]'));
    click(document.body.querySelector('button[aria-label="Move Friend groups up"]'));
    expect(preset('Home')?.getAttribute('aria-pressed')).toBe('false');
    await save(onSuccess);
    expect(create).toHaveBeenCalledWith({ name: 'Family', pages: ['projects', 'goals'], people: ['FRIENDS', 'FAMILY', 'TEAM'] });
  });

  it('asks only for the name when renaming', () => {
    form = mount(NotebookForm, { target: document.body, props: { initial: { id: 'work', name: 'Work' }, onSuccess: vi.fn() } });
    flushSync();
    expect(document.body.querySelector('input[type="checkbox"]')).toBeNull();
  });
});
