// receipts.int.test.ts: receipts no transaction names swept away: a purged transaction's, and a copy an apply left,
// while a live transaction's stays.

import { mkdir, mkdtemp, readdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Temporal } from "@app/shared";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { sweepReceipts } from "./receipts";
import { addTestEntry } from "./test-support";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

describe("sweepReceipts", () => {
  it("BUD-8: removes receipts no transaction names a day on, and keeps a transaction's own", async () => {
    const env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-receipts-sweep-")) };
    await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
    const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
    const category = await db.budgetCategory.create({
      data: { kind: "expense", name: "Groceries" },
    });
    const kept = await addTestEntry(
      db,
      {
        date: new Date("2031-03-02T00:00:00Z"),
        amount: 6_794,
        paidByMemberId: sam.id,
        source: "receipt",
      },
      [
        {
          memberId: sam.id,
          categoryId: category.id,
          amount: 6_794,
          addedByMemberId: sam.id,
        },
      ].flat(),
    );
    await db.budgetEntry.update({
      where: { id: kept.id },
      data: { receiptFile: `${kept.id}.jpg` },
    });
    const root = path.join(env.APP_DATA_DIR, "receipts");
    await mkdir(root, { recursive: true });
    // The live transaction's, a purged one's, and a fresh copy an apply is still writing a transaction for.
    const purged = "0190f3a0-0000-7000-8000-0000000000a1.pdf";
    const fresh = "0190f3a0-0000-7000-8000-0000000000a2.pdf";
    for (const name of [`${kept.id}.jpg`, purged, fresh]) {
      await writeFile(path.join(root, name), "x");
    }
    const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
    await utimes(path.join(root, `${kept.id}.jpg`), twoDaysAgo, twoDaysAgo);
    await utimes(path.join(root, purged), twoDaysAgo, twoDaysAgo);
    expect(await sweepReceipts(db, Temporal.Now.instant(), env)).toBe(1);
    expect((await readdir(root)).sort()).toEqual([`${kept.id}.jpg`, fresh].sort());
  });
});
