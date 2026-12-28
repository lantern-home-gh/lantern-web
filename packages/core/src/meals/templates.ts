// templates.ts: repeating last week and template weeks.

// Both add meals beside what the week already has and skip exact duplicates, so pressing twice adds nothing the second
// time; templates name slots and recipes by id, and a copy leaves out whatever has gone or is hidden since. Entries in
// hidden slots are never kept or copied (#234's rule, through `visibleEntryWhere`) (docs/decisions/245-templates.md).

import {
  MAX_TEMPLATE_ENTRIES,
  Temporal,
  startOfWeek,
  templateEntrySchema,
  type CopyResult,
  type MealTemplate,
  type MealTemplateUpdate,
  type NewMealTemplate,
  type TemplateEntry,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromPlainDate, toPlainDate } from "../db/dates";
import { serializable } from "../db/transaction";
import { NotFoundError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { createLogger } from "../logger";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { visibleEntryWhere } from "./plan";

const logger = createLogger("meal-templates");
const RETRY = "Someone else changed this week just now; try again.";

/** A meal to copy: a day of the source week, a slot, and a recipe or free text. */
export interface CopySource {
  readonly dayOffset: number;
  readonly slotId: string;
  readonly recipeId: string | null;
  readonly freeText: string | null;
  readonly notes: string | null;
  readonly memberIds: readonly string[];
}

/** A meal already in the target week, for spotting duplicates. */
export interface ExistingEntry {
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  readonly recipeId: string | null;
  readonly freeText: string | null;
}

/** A meal to add. */
export interface PlannedEntry {
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  readonly recipeId: string | null;
  readonly freeText: string | null;
  readonly notes: string | null;
  readonly memberIds: readonly string[];
}

/**
 * The meals a copy adds, worked out without the database: each source meal lands on its day of the target week,
 * unless its slot isn't shown, its recipe has gone, or the same meal (day, slot, and recipe or free text) is there
 * already or earlier in the copy. Members no longer active are dropped.
 *
 * @param source - The meals to copy.
 * @param existing - The target week's meals.
 * @param context - The target week's first day, and what still exists.
 * @param context.targetStart - The target week's first day.
 * @param context.visibleSlotIds - The slots that exist and are shown.
 * @param context.liveRecipeIds - The recipes that exist and aren't deleted.
 * @param context.activeMemberIds - The active members.
 * @returns The meals to add, and how many were left out.
 */
export function planCopies(
  source: readonly CopySource[],
  existing: readonly ExistingEntry[],
  context: {
    readonly targetStart: Temporal.PlainDate;
    readonly visibleSlotIds: ReadonlySet<string>;
    readonly liveRecipeIds: ReadonlySet<string>;
    readonly activeMemberIds: ReadonlySet<string>;
  },
): { readonly entries: PlannedEntry[]; readonly skipped: number } {
  const key = (
    date: Temporal.PlainDate,
    slotId: string,
    recipeId: string | null,
    freeText: string | null,
  ) => JSON.stringify([date.toString(), slotId, recipeId, freeText]);
  const seen = new Set(
    existing.map((entry) => key(entry.date, entry.slotId, entry.recipeId, entry.freeText)),
  );
  const entries: PlannedEntry[] = [];
  let skipped = 0;
  for (const meal of source) {
    const date = context.targetStart.add({ days: meal.dayOffset });
    const duplicate = key(date, meal.slotId, meal.recipeId, meal.freeText);
    const gone =
      !context.visibleSlotIds.has(meal.slotId) ||
      (meal.recipeId !== null && !context.liveRecipeIds.has(meal.recipeId));
    if (gone || seen.has(duplicate)) {
      skipped += 1;
      continue;
    }
    seen.add(duplicate);
    entries.push({
      date,
      slotId: meal.slotId,
      recipeId: meal.recipeId,
      freeText: meal.freeText,
      notes: meal.notes,
      memberIds: meal.memberIds.filter((id) => context.activeMemberIds.has(id)),
    });
  }
  return { entries, skipped };
}

/**
 * The first day of the household's week containing a day.
 *
 * @param tx - The database client or transaction.
 * @param day - Any day.
 * @returns The week's first day.
 */
async function weekOf(tx: Db | Tx, day: Temporal.PlainDate): Promise<Temporal.PlainDate> {
  const household = await tx.household.findFirst({ select: { weekStart: true } });
  return startOfWeek(day, household?.weekStart ?? 1);
}

/**
 * The visible meals of a week, as copy sources.
 *
 * @param tx - The transaction.
 * @param start - The week's first day.
 * @returns Its meals, by date, slot order, then creation.
 */
async function weekMeals(tx: Tx, start: Temporal.PlainDate): Promise<CopySource[]> {
  const rows = await tx.mealEntry.findMany({
    where: {
      ...visibleEntryWhere,
      date: { gte: fromPlainDate(start), lt: fromPlainDate(start.add({ days: 7 })) },
    },
    include: { members: { select: { memberId: true } } },
    orderBy: [{ date: "asc" }, { slot: { sortOrder: "asc" } }, { createdAt: "asc" }],
  });
  return rows.map((row) => ({
    dayOffset: toPlainDate(row.date).since(start).days,
    slotId: row.slotId,
    recipeId: row.recipeId,
    freeText: row.freeText,
    notes: row.notes,
    memberIds: row.members.map((member) => member.memberId),
  }));
}

/**
 * A template's entries as stored, each read through its schema; one that no longer parses is skipped and logged.
 *
 * @param row - The template row.
 * @param row.id - Its id, for the log.
 * @param row.entries - Its stored entries.
 * @returns The entries that parse.
 */
function readEntries(row: {
  readonly id: string;
  readonly entries: Prisma.JsonValue;
}): TemplateEntry[] {
  const stored: unknown[] = Array.isArray(row.entries) ? row.entries : [];
  const entries: TemplateEntry[] = [];
  for (const value of stored) {
    const parsed = templateEntrySchema.safeParse(value);
    if (parsed.success) entries.push(parsed.data);
    else {
      logger.warn(
        { templateId: row.id },
        "A template entry doesn't match its schema; skipping it.",
      );
    }
  }
  return entries;
}

/**
 * Template entries from a week's meals.
 *
 * @param meals - The meals.
 * @returns The entries, at most 100.
 */
function toTemplateEntries(meals: readonly CopySource[]): TemplateEntry[] {
  return meals.slice(0, MAX_TEMPLATE_ENTRIES).map((meal) => ({
    dayOffset: meal.dayOffset,
    slotId: meal.slotId,
    ...(meal.recipeId === null ? {} : { recipeId: meal.recipeId }),
    ...(meal.freeText === null ? {} : { freeText: meal.freeText }),
    ...(meal.notes === null ? {} : { notes: meal.notes }),
    memberIds: [...meal.memberIds],
  }));
}

/**
 * Copies meals into a week and records what was done.
 *
 * @param tx - The transaction.
 * @param source - The meals to copy.
 * @param targetStart - The target week's first day.
 * @returns How many were added and left out.
 *
 * Side effects: writes `meal_entry` and `meal_entry_member`.
 */
async function copyInto(
  tx: Tx,
  source: readonly CopySource[],
  targetStart: Temporal.PlainDate,
): Promise<CopyResult> {
  const [existing, slots, recipes, members] = await Promise.all([
    tx.mealEntry.findMany({
      where: {
        deletedAt: null,
        date: { gte: fromPlainDate(targetStart), lt: fromPlainDate(targetStart.add({ days: 7 })) },
      },
      select: { date: true, slotId: true, recipeId: true, freeText: true },
    }),
    tx.mealSlot.findMany({ where: { visible: true }, select: { id: true } }),
    tx.recipe.findMany({
      where: {
        id: { in: source.flatMap((meal) => (meal.recipeId === null ? [] : [meal.recipeId])) },
        deletedAt: null,
      },
      select: { id: true },
    }),
    tx.member.findMany({ where: { active: true }, select: { id: true } }),
  ]);
  const plan = planCopies(
    source,
    existing.map((row) => ({ ...row, date: toPlainDate(row.date) })),
    {
      targetStart,
      visibleSlotIds: new Set(slots.map((slot) => slot.id)),
      liveRecipeIds: new Set(recipes.map((recipe) => recipe.id)),
      activeMemberIds: new Set(members.map((member) => member.id)),
    },
  );
  for (const entry of plan.entries) {
    await tx.mealEntry.create({
      data: {
        date: fromPlainDate(entry.date),
        slotId: entry.slotId,
        recipeId: entry.recipeId,
        freeText: entry.freeText,
        notes: entry.notes,
        members: { create: entry.memberIds.map((memberId) => ({ memberId })) },
      },
    });
  }
  return { added: plan.entries.length, skipped: plan.skipped };
}

/**
 * The household's templates, by name.
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display.
 * @returns The templates.
 * @throws ForbiddenError.
 */
export async function listTemplates(db: Db, principal: Principal): Promise<MealTemplate[]> {
  authorize(principal, "records.read");
  const rows = await db.mealTemplate.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }] });
  return rows.map((row) => ({ id: row.id, name: row.name, entries: readEntries(row) }));
}

/**
 * Saves a week's shown meals as a template.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN (`activities.write`).
 * @param input - Its name, and any day of the week to keep.
 * @returns The template.
 * @throws ForbiddenError.
 *
 * Side effects: writes `meal_template` and `audit_log`; publishes a `meal_template` notice.
 */
export async function createTemplate(
  db: Db,
  principal: Principal,
  input: NewMealTemplate,
): Promise<MealTemplate> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    const entries = toTemplateEntries(await weekMeals(tx, await weekOf(tx, input.fromWeek)));
    const row = await tx.mealTemplate.create({ data: { name: input.name, entries } });
    await recordAudit(tx, {
      principal,
      action: "meal_template.create",
      entity: "meal_template",
      entityId: row.id,
      diff: { name: row.name, entries: entries.length },
    });
    await publishChange(tx, ["meal_template"], [row.id]);
    return { id: row.id, name: row.name, entries };
  });
}

/**
 * Renames a template, or keeps another week's meals in it instead.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The template.
 * @param patch - A new name, and or a week to keep.
 * @returns The template afterwards.
 * @throws ForbiddenError; NotFoundError for an unknown template.
 *
 * Side effects: writes `meal_template` and `audit_log`; publishes a `meal_template` notice.
 */
export async function updateTemplate(
  db: Db,
  principal: Principal,
  id: string,
  patch: MealTemplateUpdate,
): Promise<MealTemplate> {
  authorize(principal, "activities.write");
  return db.$transaction(async (tx) => {
    if ((await tx.mealTemplate.findUnique({ where: { id }, select: { id: true } })) === null) {
      throw new NotFoundError("There is no such template.");
    }
    const entries =
      patch.fromWeek === undefined
        ? undefined
        : toTemplateEntries(await weekMeals(tx, await weekOf(tx, patch.fromWeek)));
    const row = await tx.mealTemplate.update({
      where: { id },
      data: {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(entries === undefined ? {} : { entries }),
      },
    });
    await recordAudit(tx, {
      principal,
      action: "meal_template.update",
      entity: "meal_template",
      entityId: id,
      diff: {
        fields: Object.keys(patch),
        ...(entries === undefined ? {} : { entries: entries.length }),
      },
    });
    await publishChange(tx, ["meal_template"], [id]);
    return { id: row.id, name: row.name, entries: readEntries(row) };
  });
}

/**
 * Deletes a template. Hard: nothing refers to one.
 *
 * @param db - The database client.
 * @param principal - Whoever may delete records (`records.delete`).
 * @param id - The template.
 * @throws ForbiddenError; NotFoundError for an unknown template.
 *
 * Side effects: deletes `meal_template`; writes `audit_log`; publishes a `meal_template` notice.
 */
export async function deleteTemplate(db: Db, principal: Principal, id: string): Promise<void> {
  authorize(principal, "records.delete");
  await db.$transaction(async (tx) => {
    const deleted = await tx.mealTemplate.deleteMany({ where: { id } });
    if (deleted.count === 0) throw new NotFoundError("There is no such template.");
    await recordAudit(tx, {
      principal,
      action: "meal_template.delete",
      entity: "meal_template",
      entityId: id,
      diff: {},
    });
    await publishChange(tx, ["meal_template"], [id]);
  });
}

/**
 * Adds a template's meals to a week, beside what is there.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param id - The template.
 * @param week - Any day of the week to fill.
 * @returns How many meals were added and left out.
 * @throws ForbiddenError; NotFoundError for an unknown template.
 *
 * Side effects: writes `meal_entry`, `meal_entry_member`, and `audit_log`; publishes a `meal_entry` notice.
 */
export async function applyTemplate(
  db: Db,
  principal: Principal,
  id: string,
  week: Temporal.PlainDate,
): Promise<CopyResult> {
  authorize(principal, "activities.write");
  // Serializable, so two presses at once can't both add the week: the second sees the first's meals as duplicates.
  return serializable(db, RETRY, async (tx) => {
    const template = await tx.mealTemplate.findUnique({ where: { id } });
    if (template === null) throw new NotFoundError("There is no such template.");
    const source = readEntries(template).map((entry) => ({
      dayOffset: entry.dayOffset,
      slotId: entry.slotId,
      recipeId: entry.recipeId ?? null,
      freeText: entry.freeText ?? null,
      notes: entry.notes ?? null,
      memberIds: entry.memberIds,
    }));
    const result = await copyInto(tx, source, await weekOf(tx, week));
    await recordAudit(tx, {
      principal,
      action: "meal_plan.apply",
      entity: "meal_template",
      entityId: id,
      diff: { ...result },
    });
    await publishChange(tx, ["meal_entry"]);
    return result;
  });
}

/**
 * Copies the week before's shown meals into a week, beside what is there.
 *
 * @param db - The database client.
 * @param principal - An adult or admin, or a display with an adult's PIN.
 * @param week - Any day of the week to fill.
 * @returns How many meals were added and left out.
 * @throws ForbiddenError.
 *
 * Side effects: writes `meal_entry`, `meal_entry_member`, and `audit_log`; publishes a `meal_entry` notice.
 */
export async function repeatLastWeek(
  db: Db,
  principal: Principal,
  week: Temporal.PlainDate,
): Promise<CopyResult> {
  authorize(principal, "activities.write");
  return serializable(db, RETRY, async (tx) => {
    const target = await weekOf(tx, week);
    const result = await copyInto(tx, await weekMeals(tx, target.subtract({ days: 7 })), target);
    await recordAudit(tx, {
      principal,
      action: "meal_plan.repeat",
      entity: "meal_entry",
      entityId: null,
      diff: { week: target.toString(), ...result },
    });
    await publishChange(tx, ["meal_entry"]);
    return result;
  });
}
