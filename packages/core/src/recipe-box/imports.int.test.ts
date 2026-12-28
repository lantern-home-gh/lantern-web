// imports.int.test.ts: importing a recipe box against the fake Mealie and a real database: listing a box, starting an
// import, and the worker's run, which copies recipes with their photos and skips those imported before.

// The token must never be kept once the run ends, nor be in the audit log.

import { readFileSync } from "node:fs";
import { nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { fakeMealie } from "../integrations/mealie/test-support";
import type { Principal } from "../principal";
import {
  failStaleBoxImports,
  importedRecipeId,
  listBoxImports,
  listBoxRecipes,
  runBoxImport,
  startBoxImport,
} from "./imports";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const TOKEN = "mealie-recipe-token-41c2";
const ADDRESS = "http://mealie.local:9000";
const SOUP = {
  id: "5b1e2c4a-0000-4000-8000-000000000001",
  slug: "tomato-soup",
  name: "Tomato soup",
  image: "abc",
  recipeServings: 2,
  orgURL: "https://example.com/soup",
  recipeIngredient: [{ originalText: "1 kg tomatoes" }, { originalText: "2 onions" }],
  recipeInstructions: [{ text: "Simmer." }],
  tags: [{ name: "Soup" }],
  // Mealie's own rating, which becomes the importing admin's (#1804).
  rating: 4,
};
const TOAST = {
  id: "5b1e2c4a-0000-4000-8000-000000000002",
  slug: "toast",
  name: "Toast",
  image: null,
};
const mealie = fakeMealie({
  token: TOKEN,
  recipes: [SOUP, TOAST],
  photos: {
    [SOUP.id]: new Uint8Array(
      readFileSync(new URL("../images/fixtures/png-plain.png", import.meta.url)),
    ),
  },
});
const queued: string[] = [];
const deps = {
  fetch: mealie.fetch,
  secret: SECRET,
  queue: (job: { importId: string }) => {
    queued.push(job.importId);
    return Promise.resolve();
  },
};
let admin: Principal = { kind: "anonymous" };
const connection = { service: "mealie" as const, address: `${ADDRESS}/`, token: TOKEN };

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("importing a recipe box", () => {
  it("MEAL-3: lists a box's recipes for an admin, and answers a refused token with its code", async () => {
    expect(await listBoxRecipes(admin, connection, deps)).toEqual([
      { id: "tomato-soup", title: "Tomato soup" },
      { id: "toast", title: "Toast" },
    ]);
    await expect(
      listBoxRecipes(admin, { ...connection, token: "wrong" }, deps),
    ).rejects.toMatchObject({ name: "ValidationFailedError", code: "box_unauthorized" });
    const adult: Principal = { kind: "user", userId: "user-adult", memberId: null, role: "adult" };
    await expect(listBoxRecipes(adult, connection, deps)).rejects.toMatchObject({
      name: "ForbiddenError",
    });
  });

  it("MEAL-3: copies the whole box with its photo, as the admin's, and forgets the token at the end", async () => {
    const started = await startBoxImport(db, admin, { ...connection, recipeIds: null }, deps);
    expect(started).toMatchObject({ status: "queued", address: ADDRESS, total: 0 });
    expect(queued).toEqual([started.id]);
    expect(await runBoxImport(db, started.id, deps)).toBe("done");
    // Run once only.
    expect(await runBoxImport(db, started.id, deps)).toBeNull();
    const row = await db.recipeBoxImport.findUniqueOrThrow({ where: { id: started.id } });
    expect(row).toMatchObject({ status: "done", total: 2, imported: 2, skipped: 0, failed: 0 });
    expect(row.tokenEncrypted).toBeNull();
    const soup = await db.recipe.findUniqueOrThrow({
      where: { id: importedRecipeId("mealie", ADDRESS, "tomato-soup") },
    });
    expect(soup).toMatchObject({
      title: "Tomato soup",
      servings: 2,
      sourceUrl: "https://example.com/soup",
      createdByMemberId: admin.kind === "user" ? admin.memberId : null,
    });
    expect(soup.photoId).not.toBeNull();
    // The box's rating is the admin's own, since it was their box; a recipe without one has none (#1804).
    expect(
      await db.recipeRating.findMany({
        where: { recipeId: soup.id },
        select: { memberId: true, stars: true },
      }),
    ).toEqual([{ memberId: admin.kind === "user" ? admin.memberId : null, stars: 4 }]);
    expect(
      await db.recipeRating.count({
        where: { recipeId: importedRecipeId("mealie", ADDRESS, "toast") },
      }),
    ).toBe(0);
    const audits = await db.auditLog.findMany({
      where: { action: { in: ["recipe_box.import", "recipe.import"] } },
    });
    expect(audits.map((entry) => entry.action).sort()).toEqual([
      "recipe.import",
      "recipe.import",
      "recipe_box.import",
    ]);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
  });

  it("MEAL-3: skips recipes imported before, and those with a link a recipe has", async () => {
    mealie.state.recipes.push({
      id: "5b1e2c4a-0000-4000-8000-000000000003",
      slug: "soup-again",
      name: "Soup again",
      orgURL: "https://example.com/soup",
    });
    const started = await startBoxImport(db, admin, { ...connection, recipeIds: null }, deps);
    expect(await runBoxImport(db, started.id, deps)).toBe("done");
    expect(await db.recipeBoxImport.findUniqueOrThrow({ where: { id: started.id } })).toMatchObject(
      {
        total: 3,
        imported: 0,
        skipped: 3,
      },
    );
  });

  it("MEAL-3: counts a missing recipe as failed and goes on, and stops on a server that's gone", async () => {
    const chosen = await startBoxImport(
      db,
      admin,
      { ...connection, recipeIds: ["gone", "toast"] },
      deps,
    );
    expect(await runBoxImport(db, chosen.id, deps)).toBe("done");
    expect(await db.recipeBoxImport.findUniqueOrThrow({ where: { id: chosen.id } })).toMatchObject({
      total: 2,
      failed: 1,
      skipped: 1,
    });
    mealie.state.failWith = 503;
    const down = await startBoxImport(db, admin, { ...connection, recipeIds: null }, deps);
    expect(await runBoxImport(db, down.id, deps)).toBe("failed");
    expect(await db.recipeBoxImport.findUniqueOrThrow({ where: { id: down.id } })).toMatchObject({
      status: "failed",
      errorCode: "box_unreachable",
      tokenEncrypted: null,
    });
    mealie.state.failWith = null;
  });

  // A database error was rethrown with the row left running and its token kept for good, since the job isn't
  // retried (#1366).
  it("MEAL-3: an import whose insert throws ends failed as interrupted, without its token, and the error is thrown", async () => {
    mealie.state.recipes.push({
      id: "5b1e2c4a-0000-4000-8000-000000000004",
      slug: "bread",
      name: "Bread",
    });
    await db.$executeRawUnsafe(
      "CREATE FUNCTION refuse_recipe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$",
    );
    await db.$executeRawUnsafe(
      "CREATE TRIGGER refuse_recipe BEFORE INSERT ON recipe FOR EACH ROW EXECUTE FUNCTION refuse_recipe()",
    );
    try {
      const started = await startBoxImport(
        db,
        admin,
        { ...connection, recipeIds: ["bread"] },
        deps,
      );
      await expect(runBoxImport(db, started.id, deps)).rejects.toThrow();
      expect(
        await db.recipeBoxImport.findUniqueOrThrow({ where: { id: started.id } }),
      ).toMatchObject({ status: "failed", errorCode: "box_interrupted", tokenEncrypted: null });
      expect(
        (await listBoxImports(db, admin)).find((entry) => entry.id === started.id),
      ).toMatchObject({ status: "failed", errorCode: "box_interrupted" });
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER refuse_recipe ON recipe");
      await db.$executeRawUnsafe("DROP FUNCTION refuse_recipe()");
    }
  });

  it("MEAL-3: a start whose job can't be queued ends failed as interrupted, without its token", async () => {
    await expect(
      startBoxImport(
        db,
        admin,
        { ...connection, recipeIds: null },
        {
          ...deps,
          queue: () => Promise.reject(new Error("queue down")),
        },
      ),
    ).rejects.toThrow("queue down");
    const row = await db.recipeBoxImport.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
    expect(row).toMatchObject({
      status: "failed",
      errorCode: "box_interrupted",
      tokenEncrypted: null,
    });
  });

  // A worker restarted mid-run leaves the row running, and a lost job leaves it queued; the purge ends them.
  it("MEAL-3: ends imports left running past the job's expiry or queued for a day, clearing their tokens", async () => {
    const left = (status: "queued" | "running" | "done") =>
      db.recipeBoxImport.create({
        data: {
          service: "mealie",
          address: ADDRESS,
          tokenEncrypted: status === "done" ? null : "sealed",
          status,
          startedByUserId: "user-admin",
        },
      });
    const running = await left("running");
    const waiting = await left("queued");
    const done = await left("done");
    const statusOf = async (id: string) =>
      db.recipeBoxImport.findUniqueOrThrow({
        where: { id },
        select: { status: true, errorCode: true, tokenEncrypted: true },
      });
    const now = nowInstant();
    expect(await failStaleBoxImports(db, { now: now.add({ minutes: 30 }) })).toBe(0);
    expect(await failStaleBoxImports(db, { now: now.add({ minutes: 61 }) })).toBe(1);
    expect(await statusOf(running.id)).toEqual({
      status: "failed",
      errorCode: "box_interrupted",
      tokenEncrypted: null,
    });
    expect(await statusOf(waiting.id)).toMatchObject({
      status: "queued",
      tokenEncrypted: "sealed",
    });
    expect(await failStaleBoxImports(db, { now: now.add({ hours: 25 }) })).toBe(1);
    expect(await statusOf(waiting.id)).toEqual({
      status: "failed",
      errorCode: "box_interrupted",
      tokenEncrypted: null,
    });
    expect(await statusOf(done.id)).toEqual({
      status: "done",
      errorCode: null,
      tokenEncrypted: null,
    });
  });
});
