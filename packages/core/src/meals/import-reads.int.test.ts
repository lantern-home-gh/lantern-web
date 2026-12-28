// import-reads.int.test.ts: what an import read, compared once with the first save that changes its recipe's title or
// lines, and with a manual entry saved from a link its importer got no recipe from; and purged after 30 days.

// A favourite or a note never compares, a second change doesn't compare again, someone else's manual entry from the
// same link doesn't take the importer's row, and a row older than 30 days is neither compared nor kept.

import { normalizeSourceUrl, nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import type { Principal } from "../principal";
import { keepImportRead, purgeImportReads } from "./import-reads";
import { createRecipe, updateRecipe } from "./recipes";

const db = getDb();
let sam: Principal = { kind: "anonymous" };
let alex: Principal = { kind: "anonymous" };

const READ = {
  title: "15 Minute Lemon Caper Cod",
  ingredientLines: ["15 Minute Lemon Caper Cod", "2 cod fillets"],
  steps: ["Sear the cod."],
  servings: null,
  photo: true,
};

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const samRow = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const alexRow = await db.member.create({ data: { name: "Alex", color: "sky", role: "admin" } });
  sam = { kind: "user", userId: "user-sam", memberId: samRow.id, role: "adult" };
  alex = { kind: "user", userId: "user-alex", memberId: alexRow.id, role: "admin" };
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * An imported recipe as the import saved it, with what was read kept for it.
 *
 * @param link - Its link.
 * @returns The recipe's id.
 */
async function imported(link: string): Promise<string> {
  const recipe = await createRecipe(db, sam, {
    title: READ.title,
    sourceUrl: link,
    ingredientLines: READ.ingredientLines,
    steps: [{ text: "Sear the cod." }],
  });
  await keepImportRead(db, {
    link: recipe.sourceUrl ?? link,
    importer: "user:user-sam",
    outcome: "imported",
    recipeId: recipe.id,
    caption: "15 Minute Lemon Caper Cod\n2 cod fillets\nSear the cod.",
    read: READ,
  });
  return recipe.id;
}

describe("checkImportedSave", () => {
  it("FB-5: compares the first change to the title or lines once, and never a favourite", async () => {
    const id = await imported("https://www.instagram.com/reel/first/");
    await updateRecipe(db, sam, id, { favorite: true });
    expect(
      (await db.recipeImportRead.findFirstOrThrow({ where: { recipeId: id } })).checkedAt,
    ).toBeNull();

    await updateRecipe(db, sam, id, {
      title: "Lemon Caper Cod",
      ingredientLines: ["2 cod fillets"],
    });
    const row = await db.recipeImportRead.findFirstOrThrow({ where: { recipeId: id } });
    expect(row.checkedAt).not.toBeNull();
    expect(row.counts).toEqual({
      titleChanged: true,
      ingredientsAdded: 0,
      ingredientsRemoved: 1,
      stepsAdded: 0,
      stepsRemoved: 0,
      movedToSteps: 0,
      movedToIngredients: 0,
    });

    // A later change leaves the first comparison as it was.
    await updateRecipe(db, sam, id, { title: "Lemony Cod" });
    expect(
      (await db.recipeImportRead.findFirstOrThrow({ where: { recipeId: id } })).counts,
    ).toEqual(row.counts);
  });

  it("FB-5: takes the importer's own no-recipe row for a manual entry from its link, and names the recipe", async () => {
    // As the import keeps it, and as the recipe's save normalizes it.
    const link = normalizeSourceUrl("https://www.tiktok.com/@cook/video/2");
    await keepImportRead(db, {
      link,
      importer: "user:user-sam",
      outcome: "no_recipe",
      caption: "Easy toast",
      read: {
        title: "cook on TikTok",
        ingredientLines: [],
        steps: [],
        servings: null,
        photo: false,
      },
    });
    // Someone else's entry from the same link leaves it.
    await createRecipe(db, alex, { title: "Toast", sourceUrl: link });
    expect((await db.recipeImportRead.findFirstOrThrow({ where: { link } })).checkedAt).toBeNull();

    const recipe = await createRecipe(db, sam, {
      title: "Toast",
      sourceUrl: link,
      ingredientLines: ["Bread"],
      steps: [{ text: "Toast it." }],
    });
    const row = await db.recipeImportRead.findFirstOrThrow({ where: { link } });
    expect(row.recipeId).toBe(recipe.id);
    expect(row.counts).toMatchObject({ titleChanged: true, ingredientsAdded: 1, stepsAdded: 1 });
  });

  it("FB-5: neither compares nor keeps what was read over 30 days ago", async () => {
    const id = await imported("https://www.instagram.com/reel/old/");
    const old = fromInstant(nowInstant().subtract({ hours: 24 * 31 }));
    await db.recipeImportRead.updateMany({ where: { recipeId: id }, data: { createdAt: old } });
    await updateRecipe(db, sam, id, { title: "Old cod" });
    expect(
      (await db.recipeImportRead.findFirstOrThrow({ where: { recipeId: id } })).checkedAt,
    ).toBeNull();

    expect(await purgeImportReads(db, nowInstant())).toBe(1);
    expect(await db.recipeImportRead.count({ where: { recipeId: id } })).toBe(0);
  });
});
