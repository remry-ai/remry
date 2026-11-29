// A checklist page's or doc's body: JSON in content when bodyType is 'checklist',
// a list of items each ticked or not (a grocery list, a packing list). An item
// is written `{"text":"Milk","done":false}`, or just `"Milk"` for one not done
// yet, so Claude can write a list in one line. An item can link to a Remry
// item (`"href":"/app/people/<id>"`, or a string written as a markdown link,
// `"[Alice](/app/people/<id>)"`): the app shows it as a link with a peek, and
// its links are the checklist's mentions. Shared by the server (validation)
// and the client (the editor, peeks and print).

import { z } from 'zod';
import { ok, err, type Result } from './result';
import { docPath, entityPath, parseEntityPath } from './entity';

export const CHECKLIST_LIMITS = { items: 1000, text: 500, href: 500 } as const;

export interface ChecklistItem {
  readonly text: string;
  readonly done: boolean;
  /** The Remry item it links to, as an app path (`/app/people/<id>`, `/app/projects/<id>?doc=<id>`). */
  readonly href?: string;
}

export interface ChecklistContent {
  readonly version: 1;
  readonly items: readonly ChecklistItem[];
}

const oneLine = (t: string): string => t.replace(/\s*\r?\n\s*/g, ' ').trim();

/**
 * A link to a Remry item as the app path an item keeps: the origin, `notebook` and `open`
 * dropped (a link copied from the app has them), a doc's `?doc=` kept. Null for anything else.
 */
export const checklistHref = (href: string): string | null => {
  const ref = parseEntityPath(href);
  if (!ref) return null;
  const doc = /[?&]doc=([^&#]+)/.exec(href)?.[1];
  return doc && doc !== 'new' ? docPath(ref.entityType, ref.entityId, decodeURIComponent(doc)) : entityPath(ref.entityType, ref.entityId);
};

const MARKDOWN_LINK = /^\[([^\]]+)\]\(\s*([^)\s]+)\s*\)$/;

/** An item written as a markdown link, `[Alice](/app/people/<id>)`: its text and the link as written; null when it isn't one. */
export const markdownItemLink = (value: string): { readonly text: string; readonly href: string } | null => {
  const match = MARKDOWN_LINK.exec(value.trim());
  return match ? { text: oneLine(match[1]!), href: match[2]! } : null;
};

const HREF_HELP = 'must link to a Remry item, like /app/people/<id> (from its path or url)';

const text = z.string().max(CHECKLIST_LIMITS.text).transform(oneLine);
const href = z.string().max(CHECKLIST_LIMITS.href).transform((value, ctx) => {
  const path = checklistHref(value);
  if (path) return path;
  ctx.addIssue({ code: 'custom', message: HREF_HELP });
  return z.NEVER;
});

const itemSchema = z.union([
  text.transform((t, ctx): ChecklistItem => {
    const linked = markdownItemLink(t);
    if (!linked) return { text: t, done: false };
    const path = checklistHref(linked.href);
    if (path) return { text: linked.text, done: false, href: path };
    ctx.addIssue({ code: 'custom', message: `is a markdown link that ${HREF_HELP}` });
    return z.NEVER;
  }),
  z.object({ text, done: z.boolean().default(false), href: href.optional() }).strict()
]);

const checklistSchema = z
  .object({
    version: z.literal(1).default(1),
    items: z.array(itemSchema).max(CHECKLIST_LIMITS.items)
  })
  .strict();

export const emptyChecklist = (): ChecklistContent => ({ version: 1, items: [] });

/**
 * Validates a checklist (an object or its JSON); an empty string is a new, empty list. Blank
 * items are dropped. Errors name the item or field.
 */
export const parseChecklistContent = (input: unknown): Result<ChecklistContent> => {
  let value = input;
  if (typeof value === 'string') {
    if (!value.trim()) return ok(emptyChecklist());
    try {
      value = JSON.parse(value);
    } catch (e) {
      return err(new Error(`checklist content: invalid JSON (${e instanceof Error ? e.message : String(e)}). A checklist is {"items":[{"text":"Milk","done":false},"Eggs"]}`));
    }
  }
  const parsed = checklistSchema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'checklist'} ${issue.message}`).join('; ');
    return err(new Error(`checklist content: ${issues}. A checklist is {"items":[{"text":"Milk","done":false},"Eggs",{"text":"Ask Alice","href":"/app/people/<id>"}]}`));
  }
  // Stored in one key order, without an href when there's none, so equal lists compare equal.
  const items = parsed.data.items
    .filter((item) => item.text !== '')
    .map((item): ChecklistItem => ({ text: item.text, done: item.done, ...(item.href && { href: item.href }) }));
  return ok({ version: 1, items });
};

/** Reads a stored checklist; anything unreadable (never written by the app) reads as an empty one. */
export const readChecklistContent = (raw: string): ChecklistContent => {
  const parsed = parseChecklistContent(raw);
  return parsed.ok ? parsed.value : emptyChecklist();
};

export const isEmptyChecklist = (checklist: ChecklistContent): boolean => checklist.items.length === 0;

// Kept as text: a leading "1." or "#" would otherwise read as a list or heading.
const escapeText = (value: string): string => value.replace(/\\/g, '\\\\').replace(/([*_`[\]<>#])/g, '\\$1');

/**
 * A markdown task list, `- [x] Milk`, a linked item as a link (`- [ ] [Alice](/app/people/<id>)`),
 * for search, peeks, print, export and the checklist's mentions.
 */
export const checklistToMarkdown = (checklist: ChecklistContent): string =>
  checklist.items
    .map((item) => `- [${item.done ? 'x' : ' '}] ${item.href ? `[${escapeText(item.text)}](${item.href})` : escapeText(item.text)}`)
    .join('\n');

/** How many items are ticked, of how many: "3 of 12 done". */
export const checklistProgress = (checklist: ChecklistContent): { readonly done: number; readonly total: number } => ({
  done: checklist.items.filter((item) => item.done).length,
  total: checklist.items.length
});
