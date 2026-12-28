// slots.ts: the week planner's slots: the four defaults by kind, renamed, recoloured, reordered, and hidden, and the
// household's own. Slots are hidden, never deleted, because entries refer to them (docs/decisions/234-meal-slots.md).

import type { MealSlot, MealSlotUpdate, NewMealSlot } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { serializable } from "../db/transaction";
import { NotFoundError, ValidationFailedError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

const RETRY = "Someone else changed the meal slots just now; try again.";

/** The slots every household starts with (MEAL-1); the backfill migration writes the same rows. */
export const DEFAULT_MEAL_SLOTS = [
  { kind: "breakfast", color: "sunflower", sortOrder: 0 },
  { kind: "lunch", color: "lime", sortOrder: 1 },
  { kind: "dinner", color: "coral", sortOrder: 2 },
  { kind: "snack", color: "lavender", sortOrder: 3 },
] as const;

/**
 * A slot row on the wire.
 *
 * @param row - The row.
 * @returns The slot.
 */
function toMealSlot(row: Prisma.MealSlotGetPayload<object>): MealSlot {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    color: row.color,
    sortOrder: row.sortOrder,
    visible: row.visible,
  };
}

/**
 * Every slot, hidden ones too, in order.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns The slots.
 * @throws ForbiddenError for a principal that can't read the household.
 */
export async function listMealSlots(db: Db, principal: Principal): Promise<MealSlot[]> {
  authorize(principal, "records.read");
  const rows = await db.mealSlot.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toMealSlot);
}

/**
 * Adds a slot of the household's own, after the others.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - Its name and colour.
 * @returns The slot.
 * @throws ForbiddenError.
 *
 * Side effects: writes `meal_slot` and `audit_log`; publishes a `meal_slot` notice.
 */
export async function createMealSlot(
  db: Db,
  principal: Principal,
  input: NewMealSlot,
): Promise<MealSlot> {
  authorize(principal, "activities.write");
  return serializable(db, RETRY, async (tx) => {
    const last = await tx.mealSlot.aggregate({ _max: { sortOrder: true } });
    const row = await tx.mealSlot.create({
      data: {
        kind: "other",
        name: input.name,
        color: input.color,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "meal_slot.create",
      entity: "meal_slot",
      entityId: row.id,
      diff: { name: row.name },
    });
    await publishChange(tx, ["meal_slot"], [row.id]);
    return toMealSlot(row);
  });
}

/**
 * Changes a slot. A null name reverts a default slot to its kind's name; `sortOrder` is the position wanted, and the
 * slots are renumbered from 0 around it.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The slot.
 * @param patch - The fields to change.
 * @returns The slot afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown slot; ValidationFailedError `last_visible_slot` for hiding the
 *   only slot still shown, or `name_required` for clearing the name of a slot the household added.
 *
 * Side effects: writes `meal_slot` and `audit_log`; publishes a `meal_slot` notice.
 */
export async function updateMealSlot(
  db: Db,
  principal: Principal,
  id: string,
  patch: MealSlotUpdate,
): Promise<MealSlot> {
  authorize(principal, "activities.write");
  return serializable(db, RETRY, async (tx) => {
    const before = await tx.mealSlot.findUnique({ where: { id } });
    if (before === null) throw new NotFoundError("There is no such meal slot.");
    if (patch.name === null && before.kind === "other") {
      throw new ValidationFailedError("A slot you added needs a name.", "name_required");
    }
    if (patch.visible === false && before.visible) {
      const shown = await tx.mealSlot.count({ where: { visible: true } });
      if (shown <= 1) {
        throw new ValidationFailedError("At least one meal slot stays shown.", "last_visible_slot");
      }
    }
    await tx.mealSlot.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.color === undefined ? {} : { color: patch.color }),
        ...(patch.visible === undefined ? {} : { visible: patch.visible }),
      },
    });
    if (patch.sortOrder !== undefined) await moveSlot(tx, id, patch.sortOrder);
    const row = await tx.mealSlot.findUniqueOrThrow({ where: { id } });
    await recordAudit(tx, {
      principal,
      action: "meal_slot.update",
      entity: "meal_slot",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["meal_slot"], [id]);
    return toMealSlot(row);
  });
}

/**
 * Moves a slot to a position, renumbering every slot from 0.
 *
 * @param tx - The transaction.
 * @param id - The slot.
 * @param position - Where it should go; past the end means last.
 *
 * Side effects: writes `meal_slot`.
 */
async function moveSlot(tx: Tx, id: string, position: number): Promise<void> {
  const rows = await tx.mealSlot.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const others = rows.map((row) => row.id).filter((other) => other !== id);
  const index = Math.min(position, others.length);
  for (const [sortOrder, slotId] of [
    ...others.slice(0, index),
    id,
    ...others.slice(index),
  ].entries()) {
    await tx.mealSlot.update({ where: { id: slotId }, data: { sortOrder } });
  }
}
