// sync.int.test.ts: list sync against the fake Home Assistant and a real database: the first sync mirrors a list, and
// a change in Lantern reaches Home Assistant at the next minute.

// Changes made there are overwritten on the sweep, and a failing server backs off. Every test builds on the last, as one household's list would change over a day.

import { nowInstant, type Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptSecret, deriveKey } from "../crypto";
import { getDb } from "../db";
import { toInstant } from "../db/dates";
import { fakeHomeAssistant } from "../integrations/home-assistant/test-support";
import { LIST_SYNC_TOKEN_PURPOSE, syncDueLists, syncListSync, type ListSyncOptions } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const SHOPPING = "todo.shopping_list";
const ha = fakeHomeAssistant({
  lists: {
    [SHOPPING]: {
      name: "Shopping List",
      // Made in Home Assistant before the sync: overwritten, as Settings says.
      items: [{ uid: "ha-made", summary: "Batteries", status: "needs_action" }],
    },
  },
});

let listId = "";
let syncId = "";
const items: Record<string, string> = {};

/**
 * The options for a run.
 *
 * @param now - The run's time; now by default.
 * @returns The options, against the fake.
 */
const options = (now?: Temporal.Instant): ListSyncOptions => ({
  // The items have no units, so their words are only amounts and names; the worker's translator words units.
  words: { translate: (key) => key },
  locale: "en-GB",
  timeFormat: "h24",
  secret: SECRET,
  fetch: ha.fetch,
  ...(now === undefined ? {} : { now }),
});

/**
 * The fake's items as text and state, in its order.
 *
 * @returns Each item's summary, with "✓" when done.
 */
const remote = () =>
  (ha.state.lists[SHOPPING]?.items ?? []).map(
    (item) => `${item.summary}${item.status === "completed" ? " ✓" : ""}`,
  );

/**
 * The writes the fake has had.
 *
 * @returns Its adds, updates, and removes, in order.
 */
const writes = () =>
  ha.state.requests.filter(
    (request) => request.method === "POST" && !request.path.includes("get_items"),
  );

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const list = await db.list.create({
    data: { name: "Grocery", color: "coral", icon: "🛒", type: "grocery", sortOrder: 0 },
  });
  listId = list.id;
  for (const [index, [key, text, quantity]] of (
    [
      ["milk", "Milk", 2],
      ["bread", "Bread", null],
      ["eggs", "Eggs", 12],
    ] as const
  ).entries()) {
    items[key] = (
      await db.listItem.create({ data: { listId, text, quantity, sortOrder: index } })
    ).id;
  }
  const sync = await db.listSync.create({
    data: {
      listId,
      service: "home_assistant",
      address: "http://homeassistant.local:8123",
      tokenEncrypted: encryptSecret(deriveKey(SECRET, LIST_SYNC_TOKEN_PURPOSE), "ha-token"),
      remoteListId: SHOPPING,
      remoteListName: "Shopping List",
    },
  });
  syncId = sync.id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("list sync with Home Assistant", () => {
  it("LST-6: the first sync mirrors the list's items and removes what Home Assistant had of its own", async () => {
    expect(await syncDueLists(db, options())).toEqual([
      { outcome: "synced", added: 3, updated: 0, removed: 1 },
    ]);
    expect(remote()).toEqual(["2 Milk", "Bread", "12 Eggs"]);
    // Home Assistant answers an add without the uid: the list is read again and each item linked by its text.
    const links = await db.listSyncItem.findMany({ where: { syncId } });
    expect(new Map(links.map((link) => [link.itemId, link.remoteId]))).toEqual(
      new Map([
        [items.milk, "uid-1"],
        [items.bread, "uid-2"],
        [items.eggs, "uid-3"],
      ]),
    );
    const row = await db.listSync.findUniqueOrThrow({ where: { id: syncId } });
    expect(row).toMatchObject({ failures: 0, errorCode: null, syncStartedAt: null });
    expect(row.lastSyncedAt).not.toBeNull();
  });

  it("LST-6: with nothing changed, the next minute calls nothing", async () => {
    const asked = ha.state.requests.length;
    expect(await syncDueLists(db, options())).toEqual([]);
    expect(ha.state.requests).toHaveLength(asked);
  });

  it("LST-6: a rename, a check, and a delete in Lantern reach Home Assistant at the next minute", async () => {
    await db.listItem.update({ where: { id: items.milk ?? "" }, data: { text: "Oat milk" } });
    await db.listItem.update({
      where: { id: items.eggs ?? "" },
      data: { checked: true, checkedAt: new Date() },
    });
    await db.listItem.update({ where: { id: items.bread ?? "" }, data: { deletedAt: new Date() } });
    const before = writes().length;
    expect(await syncDueLists(db, options())).toEqual([
      { outcome: "synced", added: 0, updated: 2, removed: 1 },
    ]);
    expect(remote()).toEqual(["2 Oat milk", "12 Eggs ✓"]);
    // The same remote items, changed in place: nothing added or removed but the deleted one's.
    expect(
      writes()
        .slice(before)
        .map((request) => request.path),
    ).toEqual([
      "/api/services/todo/remove_item",
      "/api/services/todo/update_item",
      "/api/services/todo/update_item",
    ]);
    expect(await db.listSyncItem.count({ where: { syncId } })).toBe(2);
  });

  // Lantern is the master: the 15-minute sweep puts back what Lantern says, though nothing changed in Lantern.
  it("LST-6: the sweep overwrites changes made in Home Assistant", async () => {
    const list = ha.state.lists[SHOPPING];
    if (list === undefined) throw new Error("No list");
    list.items[0] = { uid: "uid-1", summary: "Renamed there", status: "completed" };
    list.items.push({ uid: "ha-new", summary: "Added there", status: "needs_action" });
    expect(await syncDueLists(db, options(nowInstant().add({ minutes: 16 })))).toEqual([
      { outcome: "synced", added: 0, updated: 1, removed: 1 },
    ]);
    expect(remote()).toEqual(["2 Oat milk", "12 Eggs ✓"]);
  });

  it("LST-6: a failing server backs off, ignoring changes meanwhile, and the sync recovers once it answers", async () => {
    // The sweep above recorded its future time as the last sync; the clock goes back to now.
    await db.listSync.update({
      where: { id: syncId },
      data: { lastSyncedAt: new Date(Date.now() - 60_000), nextSyncAt: new Date() },
    });
    ha.state.failWith = 503;
    const now = nowInstant();
    expect(await syncDueLists(db, options(now))).toEqual([
      { outcome: "failed", added: 0, updated: 0, removed: 0 },
    ]);
    const failed = await db.listSync.findUniqueOrThrow({ where: { id: syncId } });
    expect(failed).toMatchObject({ failures: 1, errorCode: "sync_unreachable" });
    expect(toInstant(failed.nextSyncAt).equals(now.add({ minutes: 15 }))).toBe(true);
    // A change during the backoff waits for it.
    await db.listItem.update({ where: { id: items.milk ?? "" }, data: { quantity: 3 } });
    expect(await syncDueLists(db, options())).toEqual([]);
    ha.state.failWith = null;
    expect(await syncDueLists(db, options(now.add({ minutes: 16 })))).toEqual([
      { outcome: "synced", added: 0, updated: 1, removed: 0 },
    ]);
    expect(remote()).toEqual(["3 Oat milk", "12 Eggs ✓"]);
    expect(await db.listSync.findUniqueOrThrow({ where: { id: syncId } })).toMatchObject({
      failures: 0,
      errorCode: null,
    });
  });

  it("LST-6: a refused token is recorded as such, and a deleted list's sync never runs", async () => {
    ha.state.token = "rotated";
    expect(await syncListSync(db, syncId, options())).toMatchObject({ outcome: "failed" });
    expect(await db.listSync.findUniqueOrThrow({ where: { id: syncId } })).toMatchObject({
      errorCode: "sync_unauthorized",
    });
    await db.list.update({ where: { id: listId }, data: { deletedAt: new Date() } });
    await db.listSync.update({ where: { id: syncId }, data: { nextSyncAt: new Date(0) } });
    const asked = ha.state.requests.length;
    expect(await syncDueLists(db, options())).toEqual([]);
    expect(await syncListSync(db, syncId, options())).toBeNull();
    expect(ha.state.requests).toHaveLength(asked);
  });
});
