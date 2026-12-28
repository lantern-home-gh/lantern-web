// history.ts: when recipes were made: "last made" and "times made", worked out when read from the meal plan's past days
// and the Made it log, a day counting once; the log itself.

// Adding and removing a Made it (docs/decisions/343-recipe-history.md).

import { nowInstant, Temporal, type NewRecipeCook, type RecipeCook } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { NO_HISTORY, toRecipeCook, type RecipeHistory } from "../db/recipes";
import { NotFoundError, ValidationFailedError } from "../errors";
import { getHouseholdIntl } from "../household/household";
import { authorize } from "../permissions";
import { actingMemberId, type Principal } from "../principal";
import { visibleEntryWhere } from "./plan";

/**
 * Today in the household's time zone: the day a Made it defaults to, and the first day the plan doesn't count yet.
 *
 * @param db - The database client.
 * @returns The date.
 */
export async function householdToday(db: Db): Promise<Temporal.PlainDate> {
  const { timeZone } = await getHouseholdIntl(db);
  return nowInstant().toZonedDateTimeISO(timeZone).toPlainDate();
}

/**
 * The histories of some recipes, or of all, in two queries however many there are.
 *
 * NOTE: a planned day counts once it has passed in the household's zone, since tonight's dinner may not be cooked yet
 * (a Made it covers today). Planned meals follow the hidden-slot rule every reader of entries follows (#234). A day
 * that is both planned and marked made, or planned twice (lunch and dinner), counts once, so the plan and the log
 * never double a cook.
 *
 * @param db - The database client or a transaction.
 * @param recipeIds - The recipes, or "all".
 * @param today - The household's today ({@link householdToday}).
 * @returns Each recipe's history; a recipe never made has no entry ({@link NO_HISTORY}).
 */
export async function recipeHistories(
  db: Db | Tx,
  recipeIds: readonly string[] | "all",
  today: Temporal.PlainDate,
): Promise<Map<string, RecipeHistory>> {
  // Sequential, not Promise.all: a transaction runs one query at a time on its connection anyway.
  const planned = await db.mealEntry.groupBy({
    by: ["recipeId", "date"],
    where: {
      ...visibleEntryWhere,
      recipeId: recipeIds === "all" ? { not: null } : { in: [...recipeIds] },
      date: { lt: fromPlainDate(today) },
    },
  });
  const cooks = await db.recipeCook.groupBy({
    by: ["recipeId", "madeOn"],
    where: recipeIds === "all" ? {} : { recipeId: { in: [...recipeIds] } },
  });
  const days = new Map<string, Set<string>>();
  const daysOf = (id: string) => {
    const set = days.get(id) ?? new Set<string>();
    days.set(id, set);
    return set;
  };
  for (const row of planned) {
    if (row.recipeId !== null) daysOf(row.recipeId).add(toPlainDate(row.date).toString());
  }
  for (const row of cooks) daysOf(row.recipeId).add(toPlainDate(row.madeOn).toString());
  const histories = new Map<string, RecipeHistory>();
  for (const [id, set] of days) {
    // ISO dates sort as strings; every set here has at least one day.
    const last = [...set].sort().at(-1);
    if (last === undefined) continue;
    histories.set(id, { lastMadeOn: Temporal.PlainDate.from(last), timesMade: set.size });
  }
  return histories;
}

/**
 * One recipe's history and its Made it log, newest first, as a recipe on the wire carries them.
 *
 * @param db - The database client or a transaction.
 * @param recipeId - The recipe.
 * @param today - The household's today ({@link householdToday}).
 * @returns Its history and log.
 */
export async function recipeHistoryAndLog(
  db: Db | Tx,
  recipeId: string,
  today: Temporal.PlainDate,
): Promise<{ readonly history: RecipeHistory; readonly cooks: RecipeCook[] }> {
  const histories = await recipeHistories(db, [recipeId], today);
  const rows = await db.recipeCook.findMany({
    where: { recipeId },
    orderBy: [{ madeOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  });
  return {
    history: histories.get(recipeId) ?? NO_HISTORY,
    cooks: rows.map((row) => toRecipeCook(row)),
  };
}

/**
 * Records that a recipe was made: Made it.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param recipeId - The recipe.
 * @param input - The day (the household's today unless given) and an optional note; an empty note is none.
 * @returns The entry.
 * @throws ForbiddenError; NotFoundError for an unknown or deleted recipe; ValidationFailedError `future_date` for a
 *   day after the household's today.
 *
 * Side effects: writes `recipe_cook` and `audit_log`; publishes a `recipe` notice.
 */
export async function addRecipeCook(
  db: Db,
  principal: Principal,
  recipeId: string,
  input: NewRecipeCook,
): Promise<RecipeCook> {
  authorize(principal, "activities.write");
  const today = await householdToday(db);
  const date = input.date ?? today;
  if (Temporal.PlainDate.compare(date, today) > 0) {
    throw new ValidationFailedError(
      "A recipe can't be made on a day still to come.",
      "future_date",
    );
  }
  const note =
    input.note === undefined || input.note === null || input.note === "" ? null : input.note;
  return db.$transaction(async (tx) => {
    const recipe = await tx.recipe.findUnique({ where: { id: recipeId } });
    if (recipe?.deletedAt !== null) throw new NotFoundError("There is no such recipe.");
    const row = await tx.recipeCook.create({
      data: { recipeId, madeOn: fromPlainDate(date), note, memberId: actingMemberId(principal) },
    });
    await recordAudit(tx, {
      principal,
      action: "recipe_cook.create",
      entity: "recipe_cook",
      entityId: row.id,
      diff: { recipeId, date: date.toString() },
    });
    await publishChange(tx, ["recipe"], [recipeId]);
    return toRecipeCook(row);
  });
}

/**
 * Removes a Made it, as when one was recorded by mistake. Planned days still count.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param recipeId - The recipe.
 * @param cookId - The entry.
 * @throws ForbiddenError; NotFoundError for an entry that isn't this recipe's.
 *
 * Side effects: deletes the `recipe_cook` row (a log line has no undo, and nothing else points at it); writes
 * `audit_log`; publishes a `recipe` notice.
 */
export async function removeRecipeCook(
  db: Db,
  principal: Principal,
  recipeId: string,
  cookId: string,
): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const row = await tx.recipeCook.findFirst({ where: { id: cookId, recipeId } });
    if (row === null) throw new NotFoundError("This recipe has no such Made it.");
    await tx.recipeCook.delete({ where: { id: cookId } });
    await recordAudit(tx, {
      principal,
      action: "recipe_cook.delete",
      entity: "recipe_cook",
      entityId: cookId,
      diff: { recipeId, date: toPlainDate(row.madeOn).toString() },
    });
    await publishChange(tx, ["recipe"], [recipeId]);
  });
}
