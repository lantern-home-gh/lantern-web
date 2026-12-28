// lists.ts: mappers from the list tables to the wire: times become Temporal instants and dates, and the unit, aisle,
// icon, and due time text columns are read through their schemas, so a value no code knows reads as none.

import {
  aisleSchema,
  clockTimeSchema,
  listIconSchema,
  unitCodeSchema,
  type List,
  type ListComment,
  type ListItem,
  mediaUrl,
  type LinkPreview,
} from "@app/shared";
import type { Prisma } from "../generated/prisma/client";
import { toInstant, toPlainDate } from "./dates";

/**
 * An item row, read with the recipes it came from, its product, and its people when the caller includes them
 * (`ITEM_INCLUDE`).
 */
type ListItemRow = Prisma.ListItemGetPayload<object> & {
  readonly recipes?: readonly { readonly recipeId: string }[];
  readonly assignees?: readonly { readonly memberId: string }[];
  readonly product?: {
    readonly id: string;
    readonly name: string;
    readonly category: string | null;
  } | null;
  readonly comments?: readonly CommentRow[];
};

/** A comment row, as `COMMENT_SELECT` reads it. */
type CommentRow = Prisma.ListItemCommentGetPayload<{ select: typeof COMMENT_SELECT }>;

/** Read comments with this, so the mapper has what it needs, their links' previews included. */
export const COMMENT_SELECT = {
  id: true,
  memberId: true,
  text: true,
  createdAt: true,
  links: {
    orderBy: { position: "asc" },
    select: {
      url: true,
      status: true,
      title: true,
      description: true,
      siteName: true,
      photo: { select: { displayKey: true, width: true, height: true } },
    },
  },
} as const satisfies Prisma.ListItemCommentSelect;

/**
 * Read items with this, so the mapper has their recipes (MEAL-4), their product (LST-10), who they're for, and their
 * live comments, oldest first (LST-13).
 */
export const ITEM_INCLUDE = {
  recipes: { select: { recipeId: true } },
  assignees: { select: { memberId: true } },
  product: { select: { id: true, name: true, category: true } },
  comments: {
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: COMMENT_SELECT,
  },
} as const satisfies Prisma.ListItemInclude;

/**
 * A comment's link on the wire.
 *
 * @param row - The row, with its photo.
 * @returns Its preview, as far as it's known.
 */
function toLinkPreview(row: CommentRow["links"][number]): LinkPreview {
  const { photo } = row;
  return {
    url: row.url,
    status: row.status,
    title: row.title,
    description: row.description,
    siteName: row.siteName,
    image:
      photo?.width == null || photo.height === null
        ? null
        : { url: mediaUrl(photo.displayKey), width: photo.width, height: photo.height },
  };
}

/**
 * A comment row on the wire.
 *
 * @param row - The row.
 * @returns The comment.
 */
export function toListComment(row: CommentRow): ListComment {
  return {
    id: row.id,
    memberId: row.memberId,
    text: row.text,
    createdAt: toInstant(row.createdAt),
    links: row.links.map(toLinkPreview),
  };
}

/**
 * An item row on the wire.
 *
 * @param row - The row.
 * @returns The item, with the recipes it came from, its product, its people, and its comments (none when read without
 *   them).
 */
export function toListItem(row: ListItemRow): ListItem {
  const assigneeIds = (row.assignees ?? []).map((link) => link.memberId).sort();
  const unit = unitCodeSchema.safeParse(row.unit);
  // A grocery item takes its product's category (LST-2), so recategorizing the product moves its items everywhere.
  const product = row.product ?? null;
  const category = aisleSchema.safeParse(product === null ? row.category : product.category);
  const dueTime = clockTimeSchema.safeParse(row.dueTime);
  return {
    id: row.id,
    listId: row.listId,
    text: row.text,
    quantity: row.quantity,
    unit: unit.success ? unit.data : null,
    category: category.success ? category.data : null,
    assigneeIds,
    assigneeId: assigneeIds[0] ?? null,
    checked: row.checked,
    checkedAt: row.checkedAt === null ? null : toInstant(row.checkedAt),
    checkedBy: row.checkedByMemberId,
    sortOrder: row.sortOrder,
    recipeIds: (row.recipes ?? []).map((link) => link.recipeId).sort(),
    dueDate: row.dueDate === null ? null : toPlainDate(row.dueDate),
    dueTime: dueTime.success ? dueTime.data : null,
    note: row.note,
    product: product === null ? null : { id: product.id, name: product.name },
    storeId: row.storeId,
    comments: (row.comments ?? []).map(toListComment),
  };
}

/**
 * A list row on the wire, with the items it was read with.
 *
 * @param row - The row.
 * @param items - Its live items, in board order.
 * @returns The list.
 */
export function toList(row: Prisma.ListGetPayload<object>, items: readonly ListItemRow[]): List {
  const icon = listIconSchema.safeParse(row.icon);
  const shown = items.map(toListItem);
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    icon: icon.success ? icon.data : "📝",
    type: row.type,
    isDefaultGrocery: row.isDefaultGrocery === true,
    sortOrder: row.sortOrder,
    uncheckedCount: shown.filter((item) => !item.checked).length,
    items: shown,
  };
}
