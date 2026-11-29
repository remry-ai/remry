// A checklist page's or doc's body: JSON in content when bodyType is 'checklist',
// a list of items each ticked or not (a grocery list, a packing list). An item
// is written `{"text":"Milk","done":false}`, or just `"Milk"` for one not done
// yet, so Claude can write a list in one line. An item can link to a Remry
// item (`"href":"/app/people/<id>"`, or a string written as a markdown link,
// `"[Alice](/app/people/<id>)"`), which the app shows as a link with a peek
// and which is one of the checklist's mentions, or to a web page
// (`"href":"https://…"`, http or https only), which opens in the browser. Shared by the server (validation)
// and the client (the editor, peeks and print).

import { z } from 'zod';
import { ok, err, type Result } from './result';
import { docPath, entityPath, parseEntityPath } from './entity';

export const CHECKLIST_LIMITS = { items: 1000, text: 500, href: 500 } as const;

/**
 * A checklist's content in a sentence, for its errors and the page and doc tools' descriptions,
 * so Claude sees where a link goes wherever it looks.
 */
export const CHECKLIST_SHAPE =
  'A checklist is {"items":["Milk",{"text":"Eggs","done":true},{"text":"Garbage bags","href":"/app/wiki/<pageId>"},{"text":"Menu","href":"https://example.com/menu"}]}: ' +
  'each item text, done and an optional href, its link, either a Remry item\'s path (the path a get or list returns: /app/people/<id>) or a web address (https://…), never markdown in text';

export interface ChecklistItem {
  readonly text: string;
  readonly done: boolean;
  /**
   * What it links to: a Remry item as its app path (`/app/people/<id>`, `/app/projects/<id>?doc=<id>`),
   * or a web page's address (`https://…`).
   */
  readonly href?: string;
}

export interface ChecklistContent {
  readonly version: 1;
  readonly items: readonly ChecklistItem[];
}

const oneLine = (t: string): string => t.replace(/\s*\r?\n\s*/g, ' ').trim();

/** A web page's address, http or https (`www.` alone taken as https), as the URL parser writes it; null for anything else. */
export const webHref = (value: string): string | null => {
  const trimmed = value.trim();
  if (/\s/.test(trimmed)) return null;
  try {
    const url = new URL(/^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? url.href : null;
  } catch {
    return null;
  }
};

/** Whether an item's link is to a Remry item (an app path) rather than a web page. */
export const isRemryHref = (href: string): boolean => href.startsWith('/app/');

/**
 * What an item keeps as its link: a Remry item's app path (the origin, `notebook` and `open`
 * dropped, as a link copied from the app has them; a doc's `?doc=` kept), or a web page's
 * address (`webHref`). Null for anything else, a `javascript:` or `mailto:` link among them.
 */
export const checklistHref = (href: string): string | null => {
  const ref = parseEntityPath(href);
  if (!ref) return webHref(href);
  const doc = /[?&]doc=([^&#]+)/.exec(href)?.[1];
  return doc && doc !== 'new' ? docPath(ref.entityType, ref.entityId, decodeURIComponent(doc)) : entityPath(ref.entityType, ref.entityId);
};

/** A web address as an item's text, when nothing better names it: its host and path, `example.com/menu`. */
export const webLabel = (href: string): string => {
  const url = new URL(href);
  return `${url.hostname.replace(/^www\./, '')}${url.pathname === '/' ? '' : url.pathname}${url.search}`.slice(0, CHECKLIST_LIMITS.text);
};

const MARKDOWN_LINK = /^\[([^\]]+)\]\(\s*([^)\s]+)\s*\)$/;

/** An item written as a markdown link, `[Alice](/app/people/<id>)`: its text and the link as written; null when it isn't one. */
export const markdownItemLink = (value: string): { readonly text: string; readonly href: string } | null => {
  const match = MARKDOWN_LINK.exec(value.trim());
  return match ? { text: oneLine(match[1]!), href: match[2]! } : null;
};

const HREF_HELP = 'must be a web address (https://…) or a link to a Remry item, like /app/people/<id> (from its path or url)';

const text = z.string().max(CHECKLIST_LIMITS.text).transform(oneLine);
const href = z.string().max(CHECKLIST_LIMITS.href).transform((value, ctx) => {
  const path = checklistHref(value);
  if (path) return path;
  ctx.addIssue({ code: 'custom', message: HREF_HELP });
  return z.NEVER;
});

/**
 * An item's text with the link it may carry: a markdown link (`[Alice](/app/people/<id>)`) is
 * its text and href, and a bare web address is a link named for its host and path. Written so
 * in `text` as well as as a string item, since that's how a link is often first tried.
 */
const linkFromText = (t: string, done: boolean, ctx: z.RefinementCtx): ChecklistItem => {
  const linked = markdownItemLink(t);
  if (!linked) {
    const web = /^(https?:\/\/|www\.)/i.test(t) ? webHref(t) : null;
    return web ? { text: webLabel(web), done, href: web } : { text: t, done };
  }
  const path = checklistHref(linked.href);
  if (path) return { text: linked.text, done, href: path };
  ctx.addIssue({ code: 'custom', message: `is a markdown link that ${HREF_HELP}` });
  return z.NEVER;
};

const stringItem = text.transform((t, ctx) => linkFromText(t, false, ctx));

const objectItem = z
  .object({ text, done: z.boolean().default(false), href: href.optional() })
  .strict()
  .transform((item, ctx): ChecklistItem => (item.href ? item : linkFromText(item.text, item.done, ctx)));

// A string or an object, each checked by its own rule, so a mistake gets that rule's error (a
// union would only say "Invalid input").
const itemSchema = z.unknown().transform((value, ctx): ChecklistItem => {
  const result = (typeof value === 'string' ? stringItem : objectItem).safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) ctx.addIssue(issue as z.IssueData);
  return z.NEVER;
});

// What a checklist's error says about an item's keys: a link goes in href, the one place it's read.
const issueMessage = (issue: z.ZodIssue): string =>
  issue.code === 'unrecognized_keys'
    ? `has ${issue.keys.map((k) => `"${k}"`).join(', ')}, but an item's keys are text, done and href (a link goes in href)`
    : issue.message;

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
      return err(new Error(`checklist content: invalid JSON (${e instanceof Error ? e.message : String(e)}). ${CHECKLIST_SHAPE}`));
    }
  }
  const parsed = checklistSchema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'checklist'} ${issueMessage(issue)}`).join('; ');
    return err(new Error(`checklist content: ${issues}. ${CHECKLIST_SHAPE}`));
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
