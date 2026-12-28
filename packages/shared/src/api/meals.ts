// meals.ts: meal planning on the wire: the planner's slots and its entries, read a week at a time and written one entry
// at a time, template weeks, adding meals to the grocery list, and AI meal ideas.

import * as z from "zod";
import { plainDateSchema } from "../temporal";
import { memberColorSchema } from "./members";
import { recipePhotoSchema } from "./recipes";

/** The kinds of slot: the four defaults, whose names are translated, and `other` for slots a household adds. */
export const MEAL_SLOT_KINDS = ["breakfast", "lunch", "dinner", "snack", "other"] as const;

export const mealSlotKindSchema = z.enum(MEAL_SLOT_KINDS);

export type MealSlotKind = z.infer<typeof mealSlotKindSchema>;

/** A row of the week planner. */
export const mealSlotSchema = z.object({
  id: z.uuid(),
  kind: mealSlotKindSchema,
  /** The household's own name; null shows the kind's translated name (always set for `other`). */
  name: z.string().nullable(),
  color: memberColorSchema,
  sortOrder: z.number().int(),
  /** Hidden slots keep their entries, which no reader uses until the slot is shown again. */
  visible: z.boolean(),
});

export type MealSlot = z.infer<typeof mealSlotSchema>;

/** Response of GET /meal-slots: every slot, hidden ones too, in order. */
export const mealSlotsResponseSchema = z.array(mealSlotSchema);

const slotNameSchema = z.string().trim().min(1).max(40);

/** Body of POST /meal-slots: a slot of the household's own, after the others. */
export const newMealSlotSchema = z.object({ name: slotNameSchema, color: memberColorSchema });

export type NewMealSlot = z.infer<typeof newMealSlotSchema>;

/** Body of PATCH /meal-slots/:id: the fields to change; a null name reverts to the kind's; `sortOrder` is a position. */
export const mealSlotUpdateSchema = z.object({
  name: slotNameSchema.nullable().optional(),
  color: memberColorSchema.optional(),
  visible: z.boolean().optional(),
  sortOrder: z.number().int().nonnegative().max(100).optional(),
});

export type MealSlotUpdate = z.infer<typeof mealSlotUpdateSchema>;

/** Path parameters of /meal-slots/:id. */
export const mealSlotParamsSchema = z.object({ id: z.uuid() });

/** The recipe an entry names: enough to show it, and whether it has since been deleted (shown struck through). */
export const mealEntryRecipeSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  photo: recipePhotoSchema.nullable(),
  deleted: z.boolean(),
});

/** One meal in the planner: a recipe or free text, on a day in a slot. */
export const mealEntrySchema = z.object({
  id: z.uuid(),
  date: plainDateSchema,
  slotId: z.uuid(),
  recipe: mealEntryRecipeSchema.nullable(),
  freeText: z.string().nullable(),
  notes: z.string().nullable(),
  memberIds: z.array(z.uuid()),
});

export type MealEntry = z.infer<typeof mealEntrySchema>;

/** Response of GET /meal-plan: the household's week (cut by its week start) and the entries in shown slots. */
export const mealWeekSchema = z.object({
  start: plainDateSchema,
  days: z.array(plainDateSchema).length(7),
  /** By date, then slot order, then when each was added. */
  entries: z.array(mealEntrySchema),
});

export type MealWeek = z.infer<typeof mealWeekSchema>;

/** Query of GET /meal-plan: any day of the week wanted. */
export const mealWeekQuerySchema = z.object({ week: plainDateSchema });

/** GET /meal-plan/next-unplanned: the first day of the next week still to plan (MEAL-9). */
export const nextUnplannedWeekSchema = z.object({ week: plainDateSchema });

/** The next week still to plan. */
export type NextUnplannedWeek = z.infer<typeof nextUnplannedWeekSchema>;

/** The longest free-text meal, in UTF-16 units as Zod counts a string's length (MEAL-2). */
export const MEAL_FREE_TEXT_MAX = 120;

const freeTextSchema = z.string().trim().min(1).max(MEAL_FREE_TEXT_MAX);
const notesSchema = z.string().trim().max(500).nullable();
const memberIdsSchema = z.array(z.uuid()).max(20);

/**
 * Body of POST /meal-entries: a day, a slot, and exactly one of a recipe and free text; an optional client-chosen
 * id (UUIDv7) for offline creates.
 */
export const newMealEntrySchema = z
  .object({
    id: z.uuid().optional(),
    date: plainDateSchema,
    slotId: z.uuid(),
    recipeId: z.uuid().optional(),
    freeText: freeTextSchema.optional(),
    notes: notesSchema.optional(),
    memberIds: memberIdsSchema.default([]),
  })
  .refine((entry) => (entry.recipeId === undefined) !== (entry.freeText === undefined), {
    message: "An entry is a recipe or free text, not both or neither.",
    path: ["recipeId"],
  });

export type NewMealEntry = z.infer<typeof newMealEntrySchema>;

/**
 * Body of PATCH /meal-entries/:id: only the fields to change. A move is `{ date, slotId }`; naming a recipe or free
 * text replaces the other; `memberIds` replaces the list.
 */
export const mealEntryUpdateSchema = z
  .object({
    date: plainDateSchema.optional(),
    slotId: z.uuid().optional(),
    recipeId: z.uuid().optional(),
    freeText: freeTextSchema.optional(),
    notes: notesSchema.optional(),
    memberIds: memberIdsSchema.optional(),
  })
  .refine((patch) => patch.recipeId === undefined || patch.freeText === undefined, {
    message: "An entry is a recipe or free text, not both.",
    path: ["recipeId"],
  });

export type MealEntryUpdate = z.infer<typeof mealEntryUpdateSchema>;

/** Path parameters of /meal-entries/:id. */
export const mealEntryParamsSchema = z.object({ id: z.uuid() });

/** A meal in a template week: a day of the week (0 is its first day), a slot, and a recipe or free text. */
export const templateEntrySchema = z
  .object({
    dayOffset: z.int().min(0).max(6),
    slotId: z.uuid(),
    recipeId: z.uuid().optional(),
    freeText: freeTextSchema.optional(),
    notes: notesSchema.optional(),
    memberIds: memberIdsSchema,
  })
  .refine((entry) => (entry.recipeId === undefined) !== (entry.freeText === undefined), {
    message: "An entry is a recipe or free text, not both or neither.",
  });

export type TemplateEntry = z.infer<typeof templateEntrySchema>;

/** The most meals a template keeps. */
export const MAX_TEMPLATE_ENTRIES = 100;

/** A saved week of meals (MEAL-8). */
export const mealTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  entries: z.array(templateEntrySchema).max(MAX_TEMPLATE_ENTRIES),
});

export type MealTemplate = z.infer<typeof mealTemplateSchema>;

/** Response of GET /meal-templates, by name. */
export const mealTemplatesResponseSchema = z.array(mealTemplateSchema);

const templateNameSchema = z.string().trim().min(1).max(60);

/** Body of POST /meal-templates: a name, and any day of the week whose meals it keeps. */
export const newMealTemplateSchema = z.object({
  name: templateNameSchema,
  fromWeek: plainDateSchema,
});

export type NewMealTemplate = z.infer<typeof newMealTemplateSchema>;

/** Body of PATCH /meal-templates/:id: a new name, and or a week to keep instead. */
export const mealTemplateUpdateSchema = z.object({
  name: templateNameSchema.optional(),
  fromWeek: plainDateSchema.optional(),
});

export type MealTemplateUpdate = z.infer<typeof mealTemplateUpdateSchema>;

/** Body of POST /meal-templates/:id/apply and POST /meal-plan/repeat: any day of the week to fill. */
export const targetWeekSchema = z.object({ week: plainDateSchema });

export type TargetWeek = z.infer<typeof targetWeekSchema>;

/**
 * What a copy did: how many meals it added, and how many it left out (already there, or naming a slot that is gone or
 * hidden, or a recipe deleted since).
 */
export const copyResultSchema = z.object({
  added: z.int().nonnegative(),
  skipped: z.int().nonnegative(),
});

export type CopyResult = z.infer<typeof copyResultSchema>;

/** Path parameters of /meal-templates/:id. */
export const mealTemplateParamsSchema = z.object({ id: z.uuid() });

/** What to add to the grocery list (MEAL-4): one recipe, a day's meals, or a week's. */
export const groceryMealsSourceSchema = z.discriminatedUnion("kind", [
  /** A recipe, scaled from its own servings to these. */
  z.object({
    kind: z.literal("recipe"),
    recipeId: z.uuid(),
    servings: z.int().min(1).max(100).optional(),
  }),
  /** A day's planned recipes, each at its own servings. */
  z.object({ kind: z.literal("day"), date: plainDateSchema }),
  /** The household's week containing a day. */
  z.object({ kind: z.literal("week"), week: plainDateSchema }),
]);

/**
 * Body of POST /meal-plan/to-grocery: the source, the list (the default Grocery list when absent), the ingredient
 * lines left out, each a recipe and its line's position, and for a line naming a choice of products ("butter or
 * margarine", LST-12) the one to add, by its place among them (the first when not named).
 */
export const toGrocerySchema = z.object({
  listId: z.uuid().optional(),
  source: groceryMealsSourceSchema,
  exclude: z
    .array(z.object({ recipeId: z.uuid(), index: z.int().min(0).max(199) }))
    .max(500)
    .optional(),
  choose: z
    .array(
      z.object({ recipeId: z.uuid(), index: z.int().min(0).max(199), part: z.int().min(0).max(4) }),
    )
    .max(500)
    .optional(),
});

export type ToGrocery = z.infer<typeof toGrocerySchema>;

/** Response of POST /meal-plan/to-grocery: the list, how many items were new and how many grew, and their ids. */
export const toGroceryResultSchema = z.object({
  listId: z.uuid(),
  added: z.int().nonnegative(),
  merged: z.int().nonnegative(),
  itemIds: z.array(z.uuid()),
});

export type ToGroceryResult = z.infer<typeof toGroceryResultSchema>;

/** One AI meal idea (MEAL-7, AI-5): a meal's name, and a short note on why it fits. */
export const mealIdeaSchema = z.object({
  title: z.string().trim().min(1).max(120),
  note: z.string().trim().max(200),
});

export type MealIdea = z.infer<typeof mealIdeaSchema>;

/** Response of POST /meal-suggestions/ideas: up to five ideas. */
export const mealIdeasResponseSchema = z.object({ ideas: z.array(mealIdeaSchema).max(5) });

export type MealIdeasResponse = z.infer<typeof mealIdeasResponseSchema>;
