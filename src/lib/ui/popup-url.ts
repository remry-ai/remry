import { get } from 'svelte/store';
import { page } from '$app/stores';
import { goto } from '$app/navigation';

// Popups are URL-driven: `?popup=<id>` opens the <Popup id> on the page.

export const openPopup = (id: string, extra?: Readonly<Record<string, string>>): Promise<void> => {
  const url = new URL(get(page).url);
  url.searchParams.set('popup', id);
  for (const [k, v] of Object.entries(extra ?? {})) url.searchParams.set(k, v);
  return goto(url.toString(), { replaceState: true, noScroll: true });
};

export interface ClosePopupOptions {
  readonly invalidate?: boolean;
  readonly clear?: readonly string[];
}

export const closePopup = (opts: ClosePopupOptions = {}): Promise<void> => {
  const url = new URL(get(page).url);
  url.searchParams.delete('popup');
  for (const k of opts.clear ?? []) url.searchParams.delete(k);
  return goto(url.toString(), {
    replaceState: true,
    noScroll: true,
    invalidateAll: opts.invalidate ?? false,
  });
};

/**
 * Whether a key closes the open popup: Escape, unless a control inside it already handled that
 * Escape (and said so with preventDefault): a search picker clearing, an editor's link field
 * closing, a rename box cancelling. Otherwise Esc there closed the whole popup and lost the form.
 */
export const closesPopup = (e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing'>): boolean =>
  e.key === 'Escape' && !e.defaultPrevented && !e.isComposing;
