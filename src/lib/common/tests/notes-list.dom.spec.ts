// NotesList: only a note's pencil opens it for editing; a click on its text or its date never does.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import NotesList from '../NotesList.svelte';

const NOTE = { id: 'n1', content: 'Prefers mornings. See [the doc](https://example.com).', createdAt: new Date('2026-12-01') };

describe('NotesList', () => {
  let app: ReturnType<typeof mount> | null = null;
  afterEach(() => {
    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
  });

  const render = (onEdit?: (note: { id: string }) => void): HTMLElement => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    app = mount(NotesList, { target, props: { notes: [NOTE], onEdit } });
    flushSync();
    return target;
  };

  it('opens a note for editing from its pencil', () => {
    const onEdit = vi.fn();
    const target = render(onEdit);
    (target.querySelector('button[aria-label="Edit note"]') as HTMLButtonElement).click();
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
  });

  it('does not open a note from a click on its text', () => {
    const onEdit = vi.fn();
    const target = render(onEdit);
    (target.querySelector('.note-body p') as HTMLElement).click();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('shows the date as text, not a button', () => {
    const onEdit = vi.fn();
    const target = render(onEdit);
    const buttons = [...target.querySelectorAll('.note-header button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Edit note']);
  });

  it('has no pencil without onEdit', () => {
    const target = render();
    expect(target.querySelector('button[aria-label="Edit note"]')).toBeNull();
  });
});
