// lists.ts: lists and their items on the wire: the board every screen reads, and the bodies of every list and item
// write, including fields later issues fill, so the persisted board never changes shape.

import * as z from "zod";
import { instantSchema, plainDateSchema } from "../temporal";
import { clockTimeSchema } from "./devices";
import { listCommentSchema } from "./list-comments";
import { memberColorSchema } from "./members";
import { unitCodeSchema } from "../recipes/units";

/** What a list is for; a grocery list groups its items by aisle (LST-2). */
export const LIST_TYPES = ["grocery", "todo", "generic"] as const;

export const listTypeSchema = z.enum(LIST_TYPES);

export type ListType = z.infer<typeof listTypeSchema>;

/** The icons a list can have: emoji presets, so every list header has one that reads on a display. */
export const LIST_ICONS = [
  "🛒",
  "✅",
  "📝",
  "🏠",
  "🧹",
  "🎒",
  "🧳",
  "🏕️",
  "🎁",
  "🎉",
  "💊",
  "🐾",
  "📚",
  "🔧",
  "🌱",
  "🍽️",
] as const;

export const listIconSchema = z.enum(LIST_ICONS);

/** The aisles grocery items are grouped under, in the order a shop is walked; `other` is last (LST-2). */
export const AISLES = [
  "produce",
  "bakery",
  "dairy_eggs",
  "meat_seafood",
  "deli",
  "frozen",
  "pantry",
  "canned",
  "baking_spices",
  "breakfast",
  "snacks",
  "beverages",
  "household",
  "personal_care",
  "baby",
  "pets",
  "other",
] as const;

export const aisleSchema = z.enum(AISLES);

export type Aisle = z.infer<typeof aisleSchema>;

const listNameSchema = z.string().trim().min(1).max(60);
const itemTextSchema = z.string().trim().min(1).max(200);
/** A quantity is a positive amount, at most a million of anything. */
const quantitySchema = z.number().positive().max(1_000_000);
/** Who an item is for, written: members by id, as many as a household has. */
const assigneeIdsSchema = z.array(z.uuid()).max(50);

/** An item as the board shows it. */
export const listItemSchema = z.object({
  id: z.uuid(),
  listId: z.uuid(),
  text: z.string(),
  quantity: z.number().positive().nullable(),
  unit: unitCodeSchema.nullable(),
  /** Its aisle, on a grocery list: its product's (LST-10); null elsewhere, or for a product without one. */
  category: aisleSchema.nullable(),
  /**
   * Who it is for, in id order (LST-2): any number of people on a to-do (LST-8), at most one elsewhere. Missing from
   * answers stored before a to-do could be for several people, and from boards a browser cached then, which aren't
   * parsed again: read it through `itemAssignees`, which falls back to `assigneeId`.
   */
  assigneeIds: z.array(z.uuid()).optional(),
  /**
   * Deprecated: the first of `assigneeIds`, or null. Still answered for a browser running a bundle from before #619,
   * whose schema requires it; this bundle reads it only through `itemAssignees`, so it can leave the answers once no
   * such bundle runs (docs/decisions/619-todo-people-screens.md).
   */
  assigneeId: z.uuid().nullable().optional(),
  checked: z.boolean(),
  checkedAt: instantSchema.nullable(),
  /**
   * Who checked a to-do (LST-8), or null for nobody, an unchecked item, and other lists' items. Missing from answers
   * stored before it, and from boards a browser cached then, which read as nobody.
   */
  checkedBy: z.uuid().nullable().optional(),
  sortOrder: z.number(),
  /** The recipes it was added from (MEAL-4); empty until meals can add to the list. */
  recipeIds: z.array(z.uuid()),
  /** A to-do's due day (LST-8); null elsewhere and for an undated to-do. */
  dueDate: plainDateSchema.nullable(),
  /** Its time on the household's wall clock, `HH:MM`; only with a due day. */
  dueTime: clockTimeSchema.nullable(),
  /** A to-do's longer note, or a grocery item's ("large", LST-10). */
  note: z.string().nullable(),
  /**
   * A grocery item's product (LST-10), whose name the board shows; null elsewhere and for a name with nothing to key
   * on. Missing from answers stored before products, which read as none.
   */
  product: z.object({ id: z.uuid(), name: z.string() }).nullish(),
  /**
   * The one store a grocery item is for (LST-9), or null for any. Missing from answers stored before stores, which read
   * as any.
   */
  storeId: z.uuid().nullish(),
  /**
   * What the household said about it, oldest first (LST-13). Missing from answers stored before comments, and from
   * boards a browser cached then, which read as none.
   */
  comments: z.array(listCommentSchema).optional(),
});

export type ListItem = z.infer<typeof listItemSchema>;

/** A to-do's note: an empty one is none. */
// NOTE: a codec rather than a transform, so a body holding a note can also be encoded: the browser's queued writes
// check their decoded bodies by a wire round trip (newItemBody in offline-writes-lists.ts), and a transform has no way
// back.
const noteSchema = z.codec(z.string().trim().max(2000), z.string().nullable(), {
  decode: (text) => (text === "" ? null : text),
  encode: (note) => note ?? "",
});

/** A list on the board: its items, unchecked first in their order, then checked ones, last checked first. */
export const listSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: memberColorSchema,
  icon: listIconSchema,
  type: listTypeSchema,
  isDefaultGrocery: z.boolean(),
  sortOrder: z.number().int(),
  uncheckedCount: z.number().int().nonnegative(),
  items: z.array(listItemSchema),
});

export type List = z.infer<typeof listSchema>;

/** Response of GET /lists: every list, in order, with its items. */
export const listsResponseSchema = z.array(listSchema);

/** Body of POST /lists. The id may be minted in the browser, so a list made offline can be written to at once. */
export const newListSchema = z.object({
  id: z.uuid().optional(),
  name: listNameSchema,
  color: memberColorSchema,
  icon: listIconSchema,
  type: listTypeSchema,
});

export type NewList = z.infer<typeof newListSchema>;

/** Body of PATCH /lists/:id: the fields to change; `sortOrder` is the position wanted among the lists. */
export const listUpdateSchema = z.object({
  name: listNameSchema.optional(),
  color: memberColorSchema.optional(),
  icon: listIconSchema.optional(),
  type: listTypeSchema.optional(),
  sortOrder: z.number().int().nonnegative().max(1000).optional(),
});

export type ListUpdate = z.infer<typeof listUpdateSchema>;

/**
 * Body of POST /lists/:id/items: an item, with an id minted in the browser so a replay is the same item. There is no
 * category: the server files grocery items under their aisle.
 */
export const newListItemSchema = z.object({
  id: z.uuid().optional(),
  text: itemTextSchema,
  quantity: quantitySchema.nullable().default(null),
  unit: unitCodeSchema.nullable().default(null),
  /** Who it is for: any number of active members on a to-do list (LST-8), at most one elsewhere (LST-2). */
  assigneeIds: assigneeIdsSchema.optional(),
  /**
   * Deprecated: one person, a shorthand for `assigneeIds`, which wins when both are sent. The screens send only
   * `assigneeIds`; this is read for a browser on an older bundle and the writes it queued (`assigneesOf`).
   */
  assigneeId: z.uuid().nullable().optional(),
  /** On a to-do list only (LST-8), as is `dueTime`; a time needs a day. `note` is a to-do's or a grocery item's. */
  dueDate: plainDateSchema.nullable().optional(),
  dueTime: clockTimeSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
  /**
   * On a grocery list only: the one store it's for (LST-9). Left out, the item is for its product's store; null is any
   * store, whatever its product's, so a client sends null only when someone chose any store.
   */
  storeId: z.uuid().nullable().optional(),
});

export type NewListItem = z.infer<typeof newListItemSchema>;

/**
 * Body of PATCH /lists/:id/items/:itemId: the fields to change. `checked` is the state wanted, not a toggle, so a
 * replayed check never unchecks; a category is an adult's recategorisation of the item's product (LST-2, LST-10). The
 * due day and its time are a to-do's (LST-8): clearing the day clears the time; the note is a to-do's or a grocery
 * item's.
 */
export const listItemUpdateSchema = z.object({
  text: itemTextSchema.optional(),
  quantity: quantitySchema.nullable().optional(),
  unit: unitCodeSchema.nullable().optional(),
  category: aisleSchema.nullable().optional(),
  /** Everyone it is for, replacing who it was for; a person already on it stays even once deactivated. */
  assigneeIds: assigneeIdsSchema.optional(),
  /** Deprecated: one person (null for no one), a shorthand for `assigneeIds`, as on a create. */
  assigneeId: z.uuid().nullable().optional(),
  checked: z.boolean().optional(),
  /**
   * On a to-do, with `checked: true` only: who did it (an active member), or null for nobody (LST-8). Left out, a
   * check records the signed-in member, or on a display the to-do's one person.
   */
  checkedBy: z.uuid().nullable().optional(),
  dueDate: plainDateSchema.nullable().optional(),
  dueTime: clockTimeSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
  /** On a grocery list only: the one store it's for (LST-9), or null for any. */
  storeId: z.uuid().nullable().optional(),
});

export type ListItemUpdate = z.infer<typeof listItemUpdateSchema>;

/** Who an item write names: the list of people, or the one-person shorthand, either left out to keep them. */
export interface AssigneeFields {
  readonly assigneeIds?: readonly string[] | undefined;
  readonly assigneeId?: string | null | undefined;
}

/**
 * Who an item write makes it for, as the server and the browser's queued writes both read it: `assigneeIds` when
 * sent, else the one-person `assigneeId` shorthand, which a browser on an older bundle sends, and a write queued
 * before #648 names. A queued body is sent as it was queued, never rewritten, since its idempotency fingerprint is
 * the body's text.
 *
 * @param body - The create or patch body.
 * @returns Everyone, once each and in id order (as items carry them), or undefined for a write that leaves them.
 */
export function assigneesOf(body: AssigneeFields): string[] | undefined {
  if (body.assigneeIds !== undefined) return [...new Set(body.assigneeIds)].sort();
  if (body.assigneeId === undefined) return undefined;
  return body.assigneeId === null ? [] : [body.assigneeId];
}

/**
 * Everyone an item is for. An item saved before a to-do could be for several people (an idempotent replay stored then,
 * or a board in a browser's offline cache, which isn't parsed again) has no `assigneeIds`, and reads as its one
 * `assigneeId`.
 *
 * @param item - The item, as the server answered it or as a browser cached it.
 * @returns Its people in id order, empty for no one.
 */
export function itemAssignees(
  item: Pick<ListItem, "assigneeIds" | "assigneeId">,
): readonly string[] {
  if (item.assigneeIds !== undefined) return item.assigneeIds;
  return typeof item.assigneeId === "string" ? [item.assigneeId] : [];
}

/**
 * Body of POST /lists/:id/items/:itemId/move: where the item should go, as an intent, so two moves made at once each
 * land where their person meant (LST-3, LST-5): right after `afterId` (null for the top), or, when that item has gone,
 * right before `beforeId` (null for the bottom); when both have gone, the item stays where it is.
 */
export const listItemMoveSchema = z.object({
  afterId: z.uuid().nullable(),
  beforeId: z.uuid().nullable().optional(),
});

export type ListItemMove = z.infer<typeof listItemMoveSchema>;

/** Body of clear-checked and restore: the items, by id, as the screen showed them. */
export const listItemIdsSchema = z.object({ itemIds: z.array(z.uuid()).min(1).max(500) });

export type ListItemIds = z.infer<typeof listItemIdsSchema>;

/** Response of POST /lists/:id/clear-checked: the items cleared, for an undo; one unchecked in between stays. */
export const clearCheckedResponseSchema = z.object({ clearedIds: z.array(z.uuid()) });

export type ClearCheckedResponse = z.infer<typeof clearCheckedResponseSchema>;

/**
 * Query of GET /lists/:id/export (LST-6): the format, whether checked items are included, and whether the answer is
 * a file to save rather than text to show.
 */
export const listExportQuerySchema = z.object({
  format: z.enum(["text", "markdown"]).default("text"),
  checked: z.stringbool().default(false),
  download: z.stringbool().default(false),
});

export type ListExportQuery = z.infer<typeof listExportQuerySchema>;

/** Path parameters of /lists/:id. */
export const listParamsSchema = z.object({ id: z.uuid() });

/** Path parameters of /lists/:id/items/:itemId. */
export const listItemParamsSchema = z.object({ id: z.uuid(), itemId: z.uuid() });
