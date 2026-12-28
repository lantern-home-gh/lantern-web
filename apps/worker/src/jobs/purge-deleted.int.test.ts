// purge-deleted.int.test.ts: the daily purge job runs the purge with the real clock: a list item deleted 40 days ago
// goes, one deleted yesterday stays, and a recipe box import left running ends (each rule is tested in core).

import { createLogger, getDb } from "@app/core";
import { afterAll, expect, it } from "vitest";
import { purgeDeletedJob } from "./purge-deleted";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

it("purges a list item deleted 40 days ago and keeps one deleted yesterday", async () => {
  const day = 24 * 60 * 60 * 1000;
  const list = await db.list.create({
    data: { name: "Grocery", color: "lime", icon: "🛒", type: "grocery", sortOrder: 0 },
  });
  await db.listItem.createMany({
    data: [
      { listId: list.id, text: "old", sortOrder: 0, deletedAt: new Date(Date.now() - 40 * day) },
      { listId: list.id, text: "recent", sortOrder: 1, deletedAt: new Date(Date.now() - day) },
    ],
  });
  await purgeDeletedJob.run({}, createLogger("test"));
  expect((await db.listItem.findMany({ select: { text: true } })).map((row) => row.text)).toEqual([
    "recent",
  ]);
});

it("ends a recipe box import left running for two hours, clearing its token, and leaves a live one", async () => {
  const left = () =>
    db.recipeBoxImport.create({
      data: {
        service: "tandoor",
        address: "http://recipes.local",
        tokenEncrypted: "sealed",
        status: "running",
        startedByUserId: "user-admin",
      },
    });
  const stale = await left();
  const live = await left();
  await db.$executeRaw`UPDATE recipe_box_import SET updated_at = now() - interval '2 hours' WHERE id = ${stale.id}::uuid`;
  await purgeDeletedJob.run({}, createLogger("test"));
  expect(await db.recipeBoxImport.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({
    status: "failed",
    errorCode: "box_interrupted",
    tokenEncrypted: null,
  });
  expect(await db.recipeBoxImport.findUniqueOrThrow({ where: { id: live.id } })).toMatchObject({
    status: "running",
    tokenEncrypted: "sealed",
  });
});
