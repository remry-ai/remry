// The checklist editor's pure parts: what typing or pasting into "Add an item" adds, and the
// JSON it saves. Used by ChecklistEditor.

import type { ChecklistItem } from '$shared/utils/checklist';

// A list marker or task box pasted with the text: "- [ ] ", "* ", "1. ", "• ".
const MARKER = /^\s*(?:[-*+•]|\d+[.)])?\s*(?:\[[ xX]\]\s*)?/;

/** The items in what was typed or pasted: one per line, list markers and blank lines dropped. */
export const splitNewItems = (input: string): readonly ChecklistItem[] =>
  input
    .split(/\r?\n/)
    .map((line) => ({ line, done: /^\s*(?:[-*+•]|\d+[.)])?\s*\[[xX]\]/.test(line) }))
    .map(({ line, done }) => ({ text: line.replace(MARKER, '').trim(), done }))
    .filter((item) => item.text !== '');

/** The checklist's JSON, as stored. */
export const checklistJson = (items: readonly ChecklistItem[]): string =>
  JSON.stringify({ version: 1, items: items.map(({ text, done }) => ({ text, done })) });
