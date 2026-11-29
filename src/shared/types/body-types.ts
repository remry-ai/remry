// What a doc's or wiki page's body is: markdown (`doc`), a spreadsheet's JSON
// (`sheet`, see $shared/utils/sheet), a drawing's JSON (`drawing`, see
// $shared/utils/drawing) or a checklist's JSON (`checklist`, see
// $shared/utils/checklist). Docs and pages take the same four.

export const BODY_TYPES = ['doc', 'sheet', 'drawing', 'checklist'] as const;

export type BodyType = (typeof BODY_TYPES)[number];

/** Reads a stored body_type; anything unknown is markdown. */
export const asBodyType = (value: string | undefined): BodyType => ((BODY_TYPES as readonly string[]).includes(value ?? '') ? (value as BodyType) : 'doc');

/** How a body type is named in messages: "a spreadsheet". */
export const BODY_NAMES: Readonly<Record<BodyType, string>> = { doc: 'doc', sheet: 'spreadsheet', drawing: 'drawing', checklist: 'checklist' };

/** How a body type is labelled in the app: a badge, a menu item, a select option. */
export const BODY_LABELS: Readonly<Record<BodyType, string>> = { doc: 'Doc', sheet: 'Spreadsheet', drawing: 'Drawing', checklist: 'Checklist' };

/** A spreadsheet, drawing or checklist: the bodies with their own editor, not markdown. */
export type StructuredBody = Exclude<BodyType, 'doc'>;

export const isStructuredBody = (bodyType: BodyType): bodyType is StructuredBody => bodyType !== 'doc';
