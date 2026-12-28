// history.int.test.ts: a recipe's history counts planned days that have passed and Made it days, a day once: two meals
// on one day, or a day both planned and marked made, are one day.

// Today's plan, later days, deleted entries, and entries in hidden slots don't count; a recipe never made has no
// history; and the rating's CHECK keeps it to one to five stars.

import { Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fromPlainDate } from "../db/dates";
import { recipeHistories } from "./history";

const db = getDb();
const TODAY = Temporal.PlainDate.from("2031-03-12");
const day = (iso: string) => fromPlainDate(Temporal.PlainDate.from(iso));

let dinner: string;
let lunch: string;

beforeAll(async () => {
  dinner = (await db.mealSlot.create({ data: { kind: "dinner", color: "coral", sortOrder: 0 } }))
    .id;
  lunch = (
    await db.mealSlot.create({
      data: { kind: "lunch", color: "sky", sortOrder: 1, visible: false },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("recipeHistories", () => {
  it("MEAL-3: counts past planned days and Made it days, each day once", async () => {
    const recipe = await db.recipe.create({ data: { title: "Soup", servings: 4 } });
    const plan = (date: string, slotId = dinner, deleted = false) =>
      db.mealEntry.create({
        data: {
          date: day(date),
          slotId,
          recipeId: recipe.id,
          ...(deleted ? { deletedAt: new Date("2031-03-11T12:00:00Z") } : {}),
        },
      });
    await plan("2031-03-05");
    // Hidden slots don't count (#234).
    await plan("2031-03-06", lunch);
    // Twice on one day, and marked made that day too: one day.
    await plan("2031-03-08");
    await plan("2031-03-08");
    await db.recipeCook.create({ data: { recipeId: recipe.id, madeOn: day("2031-03-08") } });
    await plan("2031-03-10", dinner, true);
    // Made without being planned.
    await db.recipeCook.create({ data: { recipeId: recipe.id, madeOn: day("2031-03-11") } });
    // Today's plan, and next week's, haven't happened yet.
    await plan("2031-03-12");
    await plan("2031-03-15");

    for (const ids of [[recipe.id], "all"] as const) {
      const history = (await recipeHistories(db, ids, TODAY)).get(recipe.id);
      expect(history?.lastMadeOn?.toString(), String(ids)).toBe("2031-03-11");
      expect(history?.timesMade, String(ids)).toBe(3);
    }
  });

  it("MEAL-3: has nothing for a recipe only planned for today, and counts a Made it on its own", async () => {
    const planned = await db.recipe.create({ data: { title: "Curry", servings: 4 } });
    await db.mealEntry.create({
      data: { date: day("2031-03-12"), slotId: dinner, recipeId: planned.id },
    });
    const made = await db.recipe.create({ data: { title: "Cookies", servings: 24 } });
    await db.recipeCook.create({ data: { recipeId: made.id, madeOn: day("2031-01-30") } });
    const histories = await recipeHistories(db, [planned.id, made.id], TODAY);
    expect(histories.has(planned.id)).toBe(false);
    expect(histories.get(made.id)?.lastMadeOn?.toString()).toBe("2031-01-30");
    expect(histories.get(made.id)?.timesMade).toBe(1);
  });
});

describe("recipe_rating", () => {
  it("MEAL-3: holds one to five stars, one rating per recipe and member", async () => {
    const recipe = await db.recipe.create({ data: { title: "Rated", servings: 4 } });
    const member = await db.member.create({
      data: { name: "Rater", color: "coral", role: "adult" },
    });
    for (const stars of [0, 6]) {
      await expect(
        db.recipeRating.create({ data: { recipeId: recipe.id, memberId: member.id, stars } }),
      ).rejects.toThrow(/recipe_rating_stars_check/);
    }
    for (const stars of [1, 5]) {
      const row = await db.recipeRating.upsert({
        where: { recipeId_memberId: { recipeId: recipe.id, memberId: member.id } },
        create: { recipeId: recipe.id, memberId: member.id, stars },
        update: { stars },
      });
      expect(row.stars).toBe(stars);
    }
    await expect(
      db.recipeRating.create({ data: { recipeId: recipe.id, memberId: member.id, stars: 3 } }),
    ).rejects.toThrow();
  });
});
