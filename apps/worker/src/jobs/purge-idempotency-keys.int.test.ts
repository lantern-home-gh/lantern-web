// purge-idempotency-keys.int.test.ts: the purge removes keys older than 7 days and leaves the rest.

import { createLogger, getDb } from "@app/core";
import { afterAll, expect, it } from "vitest";
import { purgeIdempotencyKeysJob } from "./purge-idempotency-keys";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

it("removes only expired keys", async () => {
  const day = 24 * 60 * 60 * 1000;
  const row = (key: string, ageMs: number) => ({
    key,
    principalId: "user:jo",
    requestHash: "h",
    statusCode: 200,
    response: {},
    createdAt: new Date(Date.now() - ageMs),
  });
  await db.idempotencyKey.createMany({
    data: [row("old", 8 * day), row("fresh", 6 * day), row("now", 0)],
  });

  await purgeIdempotencyKeysJob.run({}, createLogger("test"));

  const left = await db.idempotencyKey.findMany({ orderBy: { key: "asc" } });
  expect(left.map((r) => r.key)).toEqual(["fresh", "now"]);
});
