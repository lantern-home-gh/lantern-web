// batch.int.test.ts: the worker's minute of list syncs when runs throw: one sync's crash, a sync removed during its
// run, and a list deleted during it never strand the rest of the batch, and the crashed sync is tried again.

import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveKey, encryptSecret } from "../crypto";
import { getDb } from "../db";
import { NotFoundError } from "../errors";
import { createHomeAssistantTarget } from "../integrations/home-assistant/client";
import { fakeHomeAssistant } from "../integrations/home-assistant/test-support";
import { LIST_SYNC_TOKEN_PURPOSE, syncDueLists, type ListSyncOptions } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
/** One sync per way a run can end, each into a remote list of its own, named for it. */
const KINDS = ["crash", "gone", "deleted", "ok"] as const;
type Kind = (typeof KINDS)[number];
const ha = fakeHomeAssistant({
  lists: Object.fromEntries(KINDS.map((kind) => [`todo.${kind}`, { name: kind, items: [] }])),
});
const syncs = {} as Record<Kind, string>;
/** Whether the crashing and deleted-list syncs still throw. */
const throwing = { crash: true, deleted: true };
/** The logger's lines, parsed. */
const logged: { level: number; msg: string; syncId?: string }[] = [];

/**
 * The options for a run: the fake's target, with each kind's own behaviour when its remote list is read.
 *
 * @returns The options.
 */
const options = (): ListSyncOptions => ({
  words: { translate: (key) => key },
  locale: "en-GB",
  timeFormat: "h24",
  secret: SECRET,
  logger: pino(
    { level: "info" },
    { write: (line: string) => logged.push(JSON.parse(line) as (typeof logged)[number]) },
  ),
  targetFor: (_service, connection) => {
    const target = createHomeAssistantTarget(connection, { fetch: ha.fetch });
    return {
      ...target,
      items: async (listId) => {
        // Something that isn't the service's failure, such as a bug: thrown up to the batch.
        if (listId === "todo.crash" && throwing.crash) throw new Error("Boom");
        // What reading the list throws once it's deleted during the run.
        if (listId === "todo.deleted" && throwing.deleted) {
          throw new NotFoundError("There is no such list.");
        }
        // The admin removes the sync mid-run: its links' insert then fails on the missing row.
        if (listId === "todo.gone") await db.listSync.deleteMany({ where: { id: syncs.gone } });
        return target.items(listId);
      },
    };
  },
});

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  for (const [index, kind] of KINDS.entries()) {
    const list = await db.list.create({
      data: { name: kind, color: "coral", icon: "🛒", type: "grocery", sortOrder: index },
    });
    await db.listItem.create({ data: { listId: list.id, text: "Milk", sortOrder: 0 } });
    syncs[kind] = (
      await db.listSync.create({
        data: {
          listId: list.id,
          service: "home_assistant",
          address: "http://homeassistant.local:8123",
          tokenEncrypted: encryptSecret(deriveKey(SECRET, LIST_SYNC_TOKEN_PURPOSE), "ha-token"),
          remoteListId: `todo.${kind}`,
          remoteListName: kind,
        },
      })
    ).id;
  }
});

afterAll(async () => {
  await db.$disconnect();
});

describe("a minute of list syncs that throw", () => {
  // The batch once stopped at the first throw, leaving every sync after it claimed for ten minutes.
  it("LST-6: one sync's crash, a removed sync, and a deleted list leave the others to run", async () => {
    expect(await syncDueLists(db, options())).toEqual([
      { outcome: "synced", added: 1, updated: 0, removed: 0 },
    ]);
    expect(ha.state.lists["todo.ok"]?.items.map((item) => item.summary)).toEqual(["Milk"]);
    // The removed sync is gone and quiet; the others are let go at once, with nothing recorded as their outcome.
    expect(await db.listSync.findUnique({ where: { id: syncs.gone } })).toBeNull();
    for (const kind of ["crash", "deleted"] as const) {
      expect(await db.listSync.findUniqueOrThrow({ where: { id: syncs[kind] } })).toMatchObject({
        syncStartedAt: null,
        lastSyncedAt: null,
        failures: 0,
        errorCode: null,
      });
    }
    // Only the crash is an error worth a log line.
    expect(logged.filter((line) => line.level >= 50)).toEqual([
      expect.objectContaining({ msg: "List sync crashed", syncId: syncs.crash }),
    ]);
  });

  it("LST-6: a sync that crashed is tried again the next minute it's due", async () => {
    throwing.crash = false;
    throwing.deleted = false;
    expect(await syncDueLists(db, options())).toEqual([
      { outcome: "synced", added: 1, updated: 0, removed: 0 },
      { outcome: "synced", added: 1, updated: 0, removed: 0 },
    ]);
    for (const kind of ["crash", "deleted"] as const) {
      expect(ha.state.lists[`todo.${kind}`]?.items.map((item) => item.summary)).toEqual(["Milk"]);
    }
  });
});
