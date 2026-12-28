// plan.ts: the meal planner: a week's entries, read whole, and entries written one at a time.

// A whole- week write would lose an edit made on another screen, or replayed from an offline queue; per entry, the last
// writer wins only for that entry. Every reader of entries goes through `visibleEntryWhere`
// (docs/decisions/244-meal-plan-api.md).

import {
  Temporal,
  nowInstant,
  startOfWeek,
  weekDays,
  type MealEntry,
  type MealEntryUpdate,
  type MealWeek,
  type NewMealEntry,
  PLAN_AHEAD_WEEKS,
  weekToPlan,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate, toPlainDate } from "../db/dates";
import { toRecipePhoto } from "../db/recipes";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { checkMembers } from "../members/check";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/**
 * The entries every reader may use: not deleted, and in a slot that is shown. This is #234's hidden-slot rule in one
 * place: an entry in a hidden slot is kept and comes back when the slot is shown again, but the week, the header and
 * Today panel, adding to groceries, the calendar overlay, repeat last week, and template weeks all leave it out.
 */
export const visibleEntryWhere = {
  deletedAt: null,
  slot: { visible: true },
} as const satisfies Prisma.MealEntryWhereInput;

const ENTRY_INCLUDE = {
  recipe: { include: { photo: true } },
  members: { select: { memberId: true } },
} as const satisfies Prisma.MealEntryInclude;

type EntryRow = Prisma.MealEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>;

/**
 * An entry row on the wire.
 *
 * @param row - The row, with its recipe and members.
 * @returns The entry.
 */
function toMealEntry(row: EntryRow): MealEntry {
  return {
    id: row.id,
    date: toPlainDate(row.date),
    slotId: row.slotId,
    recipe:
      row.recipe === null
        ? null
        : {
            id: row.recipe.id,
            title: row.recipe.title,
            photo: toRecipePhoto(row.recipe.photo),
            deleted: row.recipe.deletedAt !== null,
          },
    freeText: row.freeText,
    notes: row.notes,
    memberIds: row.members.map((member) => member.memberId).sort(),
  };
}

/**
 * The household's week containing a day, and the visible entries in it.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @param day - Any day of the week wanted.
 * @returns The week's first day (by the household's week start), its seven days, and its entries by date, slot order,
 *   then when each was added.
 * @throws ForbiddenError.
 */
export async function getMealWeek(
  db: Db,
  principal: Principal,
  day: Temporal.PlainDate,
): Promise<MealWeek> {
  authorize(principal, "records.read");
  const household = await db.household.findFirst({ select: { weekStart: true } });
  const start = startOfWeek(day, household?.weekStart ?? 1);
  const rows = await db.mealEntry.findMany({
    where: {
      ...visibleEntryWhere,
      date: { gte: fromPlainDate(start), lt: fromPlainDate(start.add({ days: 7 })) },
    },
    include: ENTRY_INCLUDE,
    orderBy: [{ date: "asc" }, { slot: { sortOrder: "asc" } }, { createdAt: "asc" }, { id: "asc" }],
  });
  return { start, days: weekDays(start), entries: rows.map(toMealEntry) };
}

/**
 * The next week still to plan (MEAL-9, #1918): the first week after the household's current one with no meal in a shown
 * slot, looking up to `PLAN_AHEAD_WEEKS` ahead, or the week after those when every one is planned. Today is the
 * household's, on its clock and by its week start.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household who reads its records, or a display.
 * @param now - The current instant.
 * @returns The week's first day.
 * @throws ForbiddenError for the contributor, who doesn't read the meal plan.
 */
export async function nextUnplannedWeek(
  db: Db,
  principal: Principal,
  now: Temporal.Instant,
): Promise<Temporal.PlainDate> {
  authorize(principal, "records.read");
  const household = await db.household.findFirst({ select: { weekStart: true, timezone: true } });
  const weekStart = household?.weekStart ?? 1;
  const today = now.toZonedDateTimeISO(household?.timezone ?? "UTC").toPlainDate();
  const thisWeek = startOfWeek(today, weekStart);
  const from = thisWeek.add({ days: 7 });
  const to = thisWeek.add({ days: 7 * (PLAN_AHEAD_WEEKS + 1) });
  // Only the days with a shown meal are needed, one row each.
  const rows = await db.mealEntry.findMany({
    where: { ...visibleEntryWhere, date: { gte: fromPlainDate(from), lt: fromPlainDate(to) } },
    select: { date: true },
    distinct: ["date"],
  });
  const planned = new Set(
    rows.map((row) => startOfWeek(toPlainDate(row.date), weekStart).toString()),
  );
  return weekToPlan(thisWeek, (week) => planned.has(week.toString())) ?? from;
}

/**
 * Checks what an entry is about to name.
 *
 * @param tx - The transaction.
 * @param refs - The slot, recipe, and members to check, where they are being set.
 * @param refs.slotId - The slot.
 * @param refs.recipeId - The recipe.
 * @param refs.memberIds - The members.
 * @returns The members, each once.
 * @throws ValidationFailedError `unknown_slot` for a missing or hidden slot, `unknown_recipe` for a missing or deleted
 *   recipe, `unknown_member` for anyone not an active member.
 */
async function checkRefs(
  tx: Tx,
  refs: { slotId?: string; recipeId?: string; memberIds?: readonly string[] },
): Promise<string[] | undefined> {
  if (refs.slotId !== undefined) {
    const slot = await tx.mealSlot.findUnique({
      where: { id: refs.slotId },
      select: { visible: true },
    });
    // A hidden slot takes no new entries: they would be invisible at once.
    if (slot?.visible !== true) {
      throw new ValidationFailedError("There is no such meal slot.", "unknown_slot");
    }
  }
  if (refs.recipeId !== undefined) {
    const recipe = await tx.recipe.findUnique({
      where: { id: refs.recipeId },
      select: { deletedAt: true },
    });
    if (recipe?.deletedAt !== null) {
      throw new ValidationFailedError("There is no such recipe.", "unknown_recipe");
    }
  }
  return refs.memberIds === undefined ? undefined : checkMembers(tx, refs.memberIds);
}

/**
 * The members a change of who an entry is for leaves on it: only those it adds must be active, so a member deactivated
 * since stays until someone takes them off. The picker shows active members only, so it can't take them off, and every
 * change sends the whole set; checking them all refused any change at all (#1361).
 *
 * @param tx - The transaction.
 * @param entry - The entry's members as they are.
 * @param entry.members - Its member rows.
 * @param ids - The members the change sends.
 * @returns The members to keep, each once.
 * @throws ValidationFailedError `unknown_member` for an added id that isn't an active member.
 */
async function keptMembers(
  tx: Tx,
  entry: { readonly members: readonly { readonly memberId: string }[] },
  ids: readonly string[],
): Promise<string[]> {
  const current = new Set(entry.members.map((member) => member.memberId));
  const unique = [...new Set(ids)];
  await checkMembers(
    tx,
    unique.filter((memberId) => !current.has(memberId)),
  );
  return unique;
}

/**
 * Adds an entry. Replaying a create (the same id, still live) answers the entry as it is.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - The entry.
 * @returns The entry, and whether this request created it.
 * @throws ForbiddenError; ConflictError `exists` for an id that belongs to a deleted entry; ValidationFailedError
 *   `unknown_slot`, `unknown_recipe`, or `unknown_member`.
 *
 * Side effects: writes `meal_entry`, `meal_entry_member`, and `audit_log`; publishes a `meal_entry` notice.
 */
export async function createMealEntry(
  db: Db,
  principal: Principal,
  input: NewMealEntry,
): Promise<{ readonly entry: MealEntry; readonly created: boolean }> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    if (input.id !== undefined) {
      const existing = await tx.mealEntry.findUnique({
        where: { id: input.id },
        include: ENTRY_INCLUDE,
      });
      if (existing !== null) {
        if (existing.deletedAt !== null) {
          throw new ConflictError("A meal with this id was deleted.", "exists");
        }
        return { entry: toMealEntry(existing), created: false };
      }
    }
    const memberIds =
      (await checkRefs(tx, {
        slotId: input.slotId,
        recipeId: input.recipeId,
        memberIds: input.memberIds,
      })) ?? [];
    const row = await tx.mealEntry.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        date: fromPlainDate(input.date),
        slotId: input.slotId,
        recipeId: input.recipeId ?? null,
        freeText: input.freeText ?? null,
        notes: input.notes ?? null,
        members: { create: memberIds.map((memberId) => ({ memberId })) },
      },
      include: ENTRY_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "meal_entry.create",
      entity: "meal_entry",
      entityId: row.id,
      diff: { date: input.date.toString(), slotId: input.slotId },
    });
    await publishChange(tx, ["meal_entry"], [row.id]);
    return { entry: toMealEntry(row), created: true };
  });
}

/**
 * Changes an entry: only the fields sent. Moving is `{ date, slotId }`; a recipe or free text replaces the other; the
 * members sent replace the list. The last writer wins.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The entry.
 * @param patch - The fields to change.
 * @returns The entry afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted entry; ValidationFailedError `unknown_slot` (a move
 *   to a hidden slot included), `unknown_recipe`, or `unknown_member`.
 *
 * Side effects: writes `meal_entry`, `meal_entry_member`, and `audit_log`; publishes a `meal_entry` notice.
 */
export async function updateMealEntry(
  db: Db,
  principal: Principal,
  id: string,
  patch: MealEntryUpdate,
): Promise<MealEntry> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    const before = await tx.mealEntry.findUnique({
      where: { id },
      select: { deletedAt: true, members: { select: { memberId: true } } },
    });
    if (before?.deletedAt !== null) throw new NotFoundError("There is no such meal.");
    await checkRefs(tx, { slotId: patch.slotId, recipeId: patch.recipeId });
    const memberIds =
      patch.memberIds === undefined ? undefined : await keptMembers(tx, before, patch.memberIds);
    const row = await tx.mealEntry.update({
      where: { id },
      data: {
        ...(patch.date === undefined ? {} : { date: fromPlainDate(patch.date) }),
        ...(patch.slotId === undefined ? {} : { slotId: patch.slotId }),
        ...(patch.recipeId === undefined ? {} : { recipeId: patch.recipeId, freeText: null }),
        ...(patch.freeText === undefined ? {} : { freeText: patch.freeText, recipeId: null }),
        ...(patch.notes === undefined ? {} : { notes: patch.notes }),
        ...(memberIds === undefined
          ? {}
          : { members: { deleteMany: {}, create: memberIds.map((memberId) => ({ memberId })) } }),
      },
      include: ENTRY_INCLUDE,
    });
    await recordAudit(tx, {
      principal,
      action: "meal_entry.update",
      entity: "meal_entry",
      entityId: id,
      diff: { fields: Object.keys(patch) },
    });
    await publishChange(tx, ["meal_entry"], [id]);
    return toMealEntry(row);
  });
}

/**
 * Deletes an entry, softly. Deleting one already deleted changes nothing, so a replayed delete succeeds too.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The entry.
 * @throws ForbiddenError; NotFoundError for an id no entry ever had.
 *
 * Side effects: writes `meal_entry` and `audit_log`, and publishes a `meal_entry` notice, the first time.
 */
export async function deleteMealEntry(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "activities.write");
  await db.$transaction(async (tx) => {
    const row = await tx.mealEntry.findUnique({ where: { id }, select: { deletedAt: true } });
    if (row === null) throw new NotFoundError("There is no such meal.");
    if (row.deletedAt !== null) return;
    await tx.mealEntry.update({
      where: { id },
      data: { deletedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "meal_entry.delete",
      entity: "meal_entry",
      entityId: id,
      diff: {},
    });
    await publishChange(tx, ["meal_entry"], [id]);
  });
}
