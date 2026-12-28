// plan.int.test.ts: the meal_entry table's CHECK: an entry is a recipe or free text, never both or neither, so a bug in
// a writer can't store an entry the planner can't show.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

describe("meal_entry", () => {
  it("MEAL-2: refuses an entry with both a recipe and free text, or neither", async () => {
    const slot = await db.mealSlot.create({
      data: { kind: "dinner", color: "coral", sortOrder: 0 },
    });
    const recipe = await db.recipe.create({ data: { title: "Soup", servings: 4 } });
    const date = new Date("2031-03-12T00:00:00Z");
    await expect(
      db.mealEntry.create({
        data: { date, slotId: slot.id, recipeId: recipe.id, freeText: "Both" },
      }),
    ).rejects.toThrow(/meal_entry_target_check/);
    await expect(db.mealEntry.create({ data: { date, slotId: slot.id } })).rejects.toThrow(
      /meal_entry_target_check/,
    );
    await db.mealEntry.create({ data: { date, slotId: slot.id, freeText: "Fine" } });
    await db.mealEntry.create({ data: { date, slotId: slot.id, recipeId: recipe.id } });
    expect(await db.mealEntry.count()).toBe(2);
  });
});
