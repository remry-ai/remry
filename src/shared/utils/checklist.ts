// A checklist page's or doc's body: JSON in content when bodyType is 'checklist',
// a list of items each ticked or not (a grocery list, a packing list). An item
// is written `{"text":"Milk","done":false}`, or just `"Milk"` for one not done
// yet, so Claude can write a list in one line. Shared by the server
// (validation) and the client (the editor, peeks and print).

import { z } from 'zod';
import { ok, err, type Result } from './result';

export const CHECKLIST_LIMITS = { items: 1000, text: 500 } as const;

export interface ChecklistItem {
  readonly text: string;
  readonly done: boolean;
}

export interface ChecklistContent {
  readonly version: 1;
  readonly items: readonly ChecklistItem[];
}

const text = z.string().max(CHECKLIST_LIMITS.text).transform((t) => t.replace(/\s*\r?\n\s*/g, ' ').trim());

const itemSchema = z.union([
  text.transform((t): ChecklistItem => ({ text: t, done: false })),
  z.object({ text, done: z.boolean().default(false) }).strict()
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
    return err(new Error(`checklist content: ${issues}. A checklist is {"items":[{"text":"Milk","done":false},"Eggs"]}`));
  }
  return ok({ version: 1, items: parsed.data.items.filter((item) => item.text !== '') });
};

/** Reads a stored checklist; anything unreadable (never written by the app) reads as an empty one. */
export const readChecklistContent = (raw: string): ChecklistContent => {
  const parsed = parseChecklistContent(raw);
  return parsed.ok ? parsed.value : emptyChecklist();
};

export const isEmptyChecklist = (checklist: ChecklistContent): boolean => checklist.items.length === 0;

// Kept as text: a leading "1." or "#" would otherwise read as a list or heading.
const escapeText = (value: string): string => value.replace(/\\/g, '\\\\').replace(/([*_`[\]<>#])/g, '\\$1');

/** A markdown task list, `- [x] Milk`, for search, peeks, print and export. */
export const checklistToMarkdown = (checklist: ChecklistContent): string =>
  checklist.items.map((item) => `- [${item.done ? 'x' : ' '}] ${escapeText(item.text)}`).join('\n');

/** How many items are ticked, of how many: "3 of 12 done". */
export const checklistProgress = (checklist: ChecklistContent): { readonly done: number; readonly total: number } => ({
  done: checklist.items.filter((item) => item.done).length,
  total: checklist.items.length
});
