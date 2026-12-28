// route.int.test.ts: a transaction's receipt served to whoever reads the transaction, privately and inert, and to
// nobody else; and one its payer uploads, and only its payer.

// Covers GET and PUT /api/v1/budget/entries/:id/receipt.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, type Principal } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";
import { call, PRINCIPAL_HEADER, seedHousehold, type Seed } from "../../../../members/test-support";
import { addTestEntry } from "../../../../../../../../../../packages/core/src/budget/test-support";

vi.mock("@/server/principal", () => import("../../../../members/test-support"));

const db = getDb();
let seed: Seed;
let withReceipt: string;
let without: string;
let shared: string;

/** The start of a JPEG. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

/**
 * Uploads a receipt for a transaction, as the editor does: the file's bytes as the body, typed as the browser chose.
 *
 * @param id - The transaction.
 * @param principal - Who sends it.
 * @param body - The file's bytes.
 * @returns The response.
 */
function upload(id: string, principal: Principal, body: Uint8Array) {
  return PUT(
    new Request(`http://localhost:3000/api/v1/budget/entries/${id}/receipt`, {
      method: "PUT",
      headers: {
        "content-type": "application/octet-stream",
        [PRINCIPAL_HEADER]: JSON.stringify(principal),
      },
      body: new Uint8Array(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

/**
 * Asks for a transaction's receipt.
 *
 * @param id - The transaction.
 * @param principal - Who asks.
 * @returns The response.
 */
function receipt(id: string, principal: Principal) {
  return call(GET, "GET", `/api/v1/budget/entries/${id}/receipt`, { principal, params: { id } });
}

beforeAll(async () => {
  seed = await seedHousehold();
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), "lantern-receipt-route-"));
  await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
  const groceries = (
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
  ).id;
  const add = async (receiptFile: string | null, withAdmin = false) =>
    (
      await addTestEntry(
        db,
        {
          date: new Date("2031-03-02T00:00:00Z"),
          amount: 6_794,
          payee: "Warehouse club",
          paidByMemberId: seed.ids.adult,
          source: "receipt",
          receiptFile,
        },
        [
          {
            memberId: seed.ids.adult,
            categoryId: groceries,
            amount: 6_794,
            addedByMemberId: seed.ids.adult,
          },
          // A split with the admin, who has a share but didn't pay.
          withAdmin
            ? [
                {
                  memberId: seed.ids.admin,
                  categoryId: groceries,
                  amount: 1_000,
                  addedByMemberId: seed.ids.adult,
                },
              ]
            : [],
        ].flat(),
      )
    ).id;
  without = await add(null);
  withReceipt = await add(null);
  shared = await add(null, true);
  const name = `${withReceipt}.pdf`;
  await db.budgetEntry.update({ where: { id: withReceipt }, data: { receiptFile: name } });
  await mkdir(path.join(process.env.APP_DATA_DIR, "receipts"), { recursive: true });
  await writeFile(path.join(process.env.APP_DATA_DIR, "receipts", name), "%PDF-1.7 receipt");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/budget/entries/:id/receipt", () => {
  it("BUD-8: serves the payer their receipt, private, uncached, and inert", async () => {
    const response = await receipt(withReceipt, seed.adult);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF-1.7 receipt");
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "application/pdf",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
    });
  });

  it("BUD-8: answers 404 to an adult who can't read it until the budget is shared with them, and for none kept", async () => {
    expect((await receipt(withReceipt, seed.admin)).status).toBe(404);
    const budget = await db.budget.create({ data: { memberId: seed.ids.adult } });
    await db.budgetViewer.create({ data: { budgetId: budget.id, memberId: seed.ids.admin } });
    expect((await receipt(withReceipt, seed.admin)).status).toBe(200);
    expect((await receipt(without, seed.adult)).status).toBe(404);
  });

  it("BUD-8: refuses children, the contributor, and displays", async () => {
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await receipt(withReceipt, principal)).status).toBe(403);
    }
  });
});

describe("PUT /api/v1/budget/entries/:id/receipt", () => {
  it("BUD-8: keeps a payer's file as a typed transaction's receipt (#2038)", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7 a statement line's receipt");
    expect((await upload(without, seed.adult, pdf)).status).toBe(204);
    const served = await receipt(without, seed.adult);
    expect(served.headers.get("content-type")).toBe("application/pdf");
    expect(await served.text()).toBe("%PDF-1.7 a statement line's receipt");
  });

  it("BUD-8: replaces a receipt and removes the file it replaced", async () => {
    expect((await upload(withReceipt, seed.adult, JPEG)).status).toBe(204);
    const served = await receipt(withReceipt, seed.adult);
    expect(served.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(JPEG);
    const kept = await readdir(path.join(process.env.APP_DATA_DIR ?? "", "receipts"));
    expect(kept).not.toContain(`${withReceipt}.pdf`);
  });

  it("BUD-8: refuses anything but a PDF or a photo, and a file past 10 MB", async () => {
    const text = await upload(without, seed.adult, new TextEncoder().encode("not a receipt"));
    expect(text.status).toBe(422);
    expect(await text.json()).toMatchObject({ code: "unsupported_file" });
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(JPEG);
    const large = await upload(without, seed.adult, big);
    expect(large.status).toBe(422);
    expect(await large.json()).toMatchObject({ code: "file_too_large" });
  });

  it("BUD-8: only the payer uploads one: 403 for a share's adult, 404 outside their budget", async () => {
    const notPaid = await upload(shared, seed.admin, JPEG);
    expect(notPaid.status).toBe(403);
    expect(await notPaid.json()).toMatchObject({ code: "payer_only" });
    // No share in the admin's budget, so it isn't there for them, though they read it through the shared budget.
    expect((await upload(without, seed.admin, JPEG)).status).toBe(404);
    expect((await receipt(shared, seed.adult)).status).toBe(404);
  });

  it("BUD-8: refuses children, the contributor, and displays", async () => {
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await upload(without, principal, JPEG)).status).toBe(403);
    }
  });
});
