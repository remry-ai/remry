// NotesList: a click on a note's text opens it for editing, as its pencil does, while a link in
// it keeps its own click.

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

  it('opens a note for editing from a click on its text', () => {
    const onEdit = vi.fn();
    const target = render(onEdit);
    (target.querySelector('.note-body p') as HTMLElement).click();
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
  });

  it('leaves a click on a link in the note to the link', () => {
    const onEdit = vi.fn();
    const target = render(onEdit);
    const link = target.querySelector('.note-body a') as HTMLAnchorElement;
    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('is plain text without onEdit', () => {
    const target = render();
    expect(target.querySelector('.note-body')!.classList.contains('editable')).toBe(false);
    expect(target.querySelector('.note-body')!.getAttribute('title')).toBeNull();
  });
});
