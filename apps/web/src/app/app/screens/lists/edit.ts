// edit.ts: an item's edit as a change: the fields as typed and the patch they make, so a save sends only what changed (a
// check made meanwhile isn't undone), or the field that keeps it from saving.

import {
  Temporal,
  itemAssignees,
  itemName,
  type ListItem,
  type ListItemUpdate,
  type UnitCode,
} from "@app/shared";

/** The item editor's fields. */
export interface ItemDraft {
  readonly text: string;
  /** As typed; blank for none. */
  readonly quantity: string;
  readonly unit: UnitCode | null;
  /** Who it is for: several people on a to-do (LST-8), at most one elsewhere. */
  readonly assigneeIds: readonly string[];
  /** A to-do's due day as `YYYY-MM-DD`, its time as `HH:MM`, and its note; blank for none (LST-8). */
  readonly dueDate: string;
  readonly dueTime: string;
  readonly note: string;
  /** The store a grocery item is for (LST-9), or null for any. */
  readonly storeId: string | null;
}

/** A field a draft can't be saved with; `text` is a blank name and `textLength` one past `MAX_ITEM_TEXT`. */
export type DraftError = "text" | "textLength" | "quantity" | "dueDate" | "dueTime";

/** What a draft makes: a patch, none when nothing changed, or the field that is wrong. */
export type DraftResult =
  | { readonly ok: true; readonly patch: Omit<ListItemUpdate, "category"> | null }
  | { readonly ok: false; readonly error: DraftError };

/** The longest item text the API takes, which the editor's field also holds to. */
export const MAX_ITEM_TEXT = 200;
/** The largest quantity the API takes. */
const MAX_QUANTITY = 1_000_000;

/**
 * The draft an item starts its edit from.
 *
 * @param item - The item.
 * @returns Its fields, the quantity as text.
 */
export function draftOf(item: ListItem): ItemDraft {
  return {
    // The name the row shows (its product's, LST-10), so the editor names it as the board does.
    text: itemName(item),
    quantity: item.quantity === null ? "" : String(item.quantity),
    unit: item.unit,
    assigneeIds: itemAssignees(item),
    dueDate: item.dueDate?.toString() ?? "",
    dueTime: item.dueTime ?? "",
    note: item.note ?? "",
    storeId: item.storeId ?? null,
  };
}

/**
 * A due day as typed.
 *
 * @param text - `YYYY-MM-DD`, or blank.
 * @returns The day, null for blank, or undefined for text that isn't a day.
 */
function readDay(text: string): Temporal.PlainDate | null | undefined {
  if (text === "") return null;
  try {
    return Temporal.PlainDate.from(text);
  } catch {
    return undefined;
  }
}

/**
 * Compares a draft with the item.
 *
 * @param item - The item as the editor opened it, not as it is now, so a field changed elsewhere since isn't sent back.
 * @param draft - The fields as edited.
 * @returns The patch of changed fields (null when there are none), or the field to fix: the text can't be blank
 *   (`text`) or over 200 characters (`textLength`), the quantity is blank or a positive number up to a million, with a
 *   decimal point or comma, the due day is blank or a day, and a time needs a day.
 */
export function diffDraft(item: ListItem, draft: ItemDraft): DraftResult {
  const text = draft.text.trim();
  if (text === "") return { ok: false, error: "text" };
  if (text.length > MAX_ITEM_TEXT) return { ok: false, error: "textLength" };
  const typed = draft.quantity.trim().replace(",", ".");
  let quantity: number | null = null;
  if (typed !== "") {
    quantity = Number(typed);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
      return { ok: false, error: "quantity" };
    }
  }
  const dueDate = readDay(draft.dueDate.trim());
  if (dueDate === undefined) return { ok: false, error: "dueDate" };
  const dueTime = draft.dueTime.trim() === "" ? null : draft.dueTime.trim();
  if (dueTime !== null && (dueDate === null || !/^\d{2}:\d{2}$/.test(dueTime))) {
    return { ok: false, error: "dueTime" };
  }
  const note = draft.note.trim() === "" ? null : draft.note.trim();
  const patch: { -readonly [K in keyof ListItemUpdate]: ListItemUpdate[K] } = {};
  // Against the name the editor started from, so an untouched name sends nothing.
  if (text !== itemName(item)) patch.text = text;
  if (quantity !== item.quantity) patch.quantity = quantity;
  if (draft.unit !== item.unit) patch.unit = draft.unit;
  // Who it's for as a set: choosing the same people in another order changes nothing.
  const people = [...new Set(draft.assigneeIds)].sort();
  if (people.join() !== [...itemAssignees(item)].sort().join()) patch.assigneeIds = people;
  if ((dueDate?.toString() ?? null) !== (item.dueDate?.toString() ?? null)) patch.dueDate = dueDate;
  if (dueTime !== item.dueTime) patch.dueTime = dueTime;
  if (note !== item.note) patch.note = note;
  if (draft.storeId !== (item.storeId ?? null)) patch.storeId = draft.storeId;
  return { ok: true, patch: Object.keys(patch).length === 0 ? null : patch };
}
