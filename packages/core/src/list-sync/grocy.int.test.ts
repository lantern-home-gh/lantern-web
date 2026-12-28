// grocy.int.test.ts: list sync into the fake Grocy and a real database: Grocy answers each add with its row's id, so
// items are linked as they are added, without reading the list again.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveKey, encryptSecret } from "../crypto";
import { getDb } from "../db";
import { fakeGrocy } from "../integrations/grocy/test-support";
import { LIST_SYNC_TOKEN_PURPOSE, syncListSync, type ListSyncOptions } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const grocy = fakeGrocy({
  // A row Grocy had of its own, for a product: overwritten, as for any service.
  rows: [{ id: 7, shopping_list_id: 1, product_id: 3, note: null, amount: 2, done: 0 }],
});
const options: ListSyncOptions = {
  // The items have no units, so their words are only amounts and names.
  words: { translate: (key) => key },
  locale: "en-GB",
  timeFormat: "h24",
  secret: SECRET,
  fetch: grocy.fetch,
};
let syncId = "";
const items: Record<string, string> = {};

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const list = await db.list.create({
    data: { name: "Grocery", color: "coral", icon: "🛒", type: "grocery", sortOrder: 0 },
  });
  for (const [index, text] of ["Milk", "Bread"].entries()) {
    items[text] = (
      await db.listItem.create({ data: { listId: list.id, text, sortOrder: index } })
    ).id;
  }
  syncId = (
    await db.listSync.create({
      data: {
        listId: list.id,
        service: "grocy",
        address: "http://grocy.local",
        tokenEncrypted: encryptSecret(deriveKey(SECRET, LIST_SYNC_TOKEN_PURPOSE), "grocy-key"),
        remoteListId: "1",
        remoteListName: "Shopping list",
      },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("list sync with Grocy", () => {
  it("LST-6: mirrors the list, linking each item by the id Grocy answers, and a check marks its row done", async () => {
    expect(await syncListSync(db, syncId, options)).toEqual({
      outcome: "synced",
      added: 2,
      updated: 0,
      removed: 1,
    });
    expect(grocy.state.rows.map((row) => [row.id, row.note, row.done])).toEqual([
      [101, "Milk", 0],
      [102, "Bread", 0],
    ]);
    // One read of the list: the adds gave their ids.
    expect(grocy.state.requests.filter((request) => request.path.includes("query")).length).toBe(1);
    const links = await db.listSyncItem.findMany({ where: { syncId } });
    expect(new Map(links.map((link) => [link.itemId, link.remoteId]))).toEqual(
      new Map([
        [items.Milk, "101"],
        [items.Bread, "102"],
      ]),
    );
    await db.listItem.update({
      where: { id: items.Bread ?? "" },
      data: { checked: true, checkedAt: new Date() },
    });
    expect(await syncListSync(db, syncId, options)).toMatchObject({ updated: 1 });
    expect(grocy.state.rows.find((row) => row.id === 102)?.done).toBe(1);
  });
});
