// mealie.int.test.ts: list sync into the fake Mealie and a real database: items linked by the ids Mealie answers, and
// two items with the same text, which Mealie merges into one, never sharing a link.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveKey, encryptSecret } from "../crypto";
import { getDb } from "../db";
import { fakeMealie } from "../integrations/mealie/test-support";
import { LIST_SYNC_TOKEN_PURPOSE, syncListSync, type ListSyncOptions } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const mealie = fakeMealie();
const options: ListSyncOptions = {
  // The items have no units, so their words are only names.
  words: { translate: (key) => key },
  locale: "en-GB",
  timeFormat: "h24",
  secret: SECRET,
  fetch: mealie.fetch,
};
let syncId = "";

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const list = await db.list.create({
    data: { name: "Grocery", color: "coral", icon: "🛒", type: "grocery", sortOrder: 0 },
  });
  // Two lines with one text: Mealie keeps one item for both.
  for (const [index, text] of ["Milk", "Bread", "Bread"].entries()) {
    await db.listItem.create({ data: { listId: list.id, text, sortOrder: index } });
  }
  syncId = (
    await db.listSync.create({
      data: {
        listId: list.id,
        service: "mealie",
        address: "http://mealie.local:9000",
        tokenEncrypted: encryptSecret(deriveKey(SECRET, LIST_SYNC_TOKEN_PURPOSE), "mealie-token"),
        remoteListId: "list-1",
        remoteListName: "Groceries",
      },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("list sync with Mealie", () => {
  // Without the guard, both Breads would be linked to Mealie's one item, which the links' key refuses.
  it("LST-6: mirrors the list, and a merged add leaves the second item unlinked rather than sharing a link", async () => {
    expect(await syncListSync(db, syncId, options)).toMatchObject({ outcome: "synced", added: 3 });
    expect(mealie.state.items.map((entry) => entry.note)).toEqual(["Milk", "Bread"]);
    const links = await db.listSyncItem.findMany({ where: { syncId } });
    expect(links.map((link) => link.remoteId).sort()).toEqual(["item-1", "item-2"]);
    // The next run tries the second Bread again, Mealie merges it again, and nothing else changes.
    expect(await syncListSync(db, syncId, options)).toMatchObject({
      outcome: "synced",
      added: 1,
      updated: 0,
      removed: 0,
    });
    expect(mealie.state.items.map((entry) => entry.note)).toEqual(["Milk", "Bread"]);
  });
});
