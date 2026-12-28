// route.int.test.ts: POST /api/v1/budget/entries/:id/receipt/read refuses everyone but the transaction's payer, and
// refuses with AI off, before any file is read or queued.

// The read itself, queued and run, is covered by packages/core/src/budget/receipt-reads.int.test.ts.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, type Principal } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { PRINCIPAL_HEADER, seedHousehold, type Seed } from "../../../../../members/test-support";
import { addTestEntry } from "../../../../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../../../../members/test-support"));

const db = getDb();
const PDF = new TextEncoder().encode("%PDF-1.7\n% a receipt\n");
let seed: Seed;
let entry: string;

/**
 * Sends a receipt to be read, as the editor does: the file's bytes as the body.
 *
 * @param id - The transaction.
 * @param principal - Who sends it.
 * @returns The response.
 */
function read(id: string, principal: Principal) {
  return POST(
    new Request(`http://localhost:3000/api/v1/budget/entries/${id}/receipt/read`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        [PRINCIPAL_HEADER]: JSON.stringify(principal),
      },
      body: new Uint8Array(PDF),
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeAll(async () => {
  seed = await seedHousehold();
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), "lantern-receipt-read-route-"));
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
  const groceries = (
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
  ).id;
  entry = (
    await addTestEntry(
      db,
      {
        date: new Date("2031-03-02T00:00:00Z"),
        amount: 6_794,
        payee: "Warehouse club",
        paidByMemberId: seed.ids.adult,
      },
      [
        {
          memberId: seed.ids.adult,
          categoryId: groceries,
          amount: 6_794,
          addedByMemberId: seed.ids.adult,
        },
      ],
    )
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("POST /api/v1/budget/entries/:id/receipt/read", () => {
  it("BUD-8: refuses children, the contributor, and displays (#2039)", async () => {
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await read(entry, principal)).status).toBe(403);
    }
  });

  it("BUD-8: answers 404 for a transaction outside the caller's budget", async () => {
    expect((await read(entry, seed.admin)).status).toBe(404);
  });

  it("BUD-8: refuses with AI off, saving nothing", async () => {
    const response = await read(entry, seed.adult);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ai_off" });
    expect(await db.aiImport.count()).toBe(0);
  });
});
