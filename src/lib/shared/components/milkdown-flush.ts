// Milkdown reports a change 200ms after the typing stops (plugin-listener's debounce), so a Save
// clicked straight after typing sent the text from before the last words. Leaving the editor (a
// click on Save blurs it first) reports the text at once.

import { editorViewCtx, serializerCtx, type Editor } from '@milkdown/core';
import { listenerCtx } from '@milkdown/plugin-listener';
import { unescapePageBreaks } from './line-breaks';

/** Milkdown's context, as `Editor.config` hands it over. */
type Ctx = Parameters<Parameters<Editor['config']>[0]>[0];

/** Calls `onChange` with the editor's markdown when a change settles and, at once, when it loses focus. */
export const reportMarkdown = (ctx: Ctx, onChange: (markdown: string) => void): void => {
  let last: string | null = null;
  const report = (md: string): void => {
    const markdown = unescapePageBreaks(md);
    if (markdown === last) return;
    last = markdown;
    onChange(markdown);
  };
  ctx.get(listenerCtx)
    .markdownUpdated((_ctx, md) => report(md))
    .blur((c) => report(c.get(serializerCtx)(c.get(editorViewCtx).state.doc)));
};
