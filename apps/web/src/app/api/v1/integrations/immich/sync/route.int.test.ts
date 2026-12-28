// route.int.test.ts: POST /api/v1/integrations/immich/sync: Sync now for admins only, 404 while Immich isn't connected,
// and a connection brought forward to sync at the worker's next minute, audited and announced.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { immichConnectionResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../../events/test-support"));

const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const syncNow = (principal = seed.admin) =>
  call(POST, "POST", "/api/v1/integrations/immich/sync", { principal });

describe("POST /api/v1/integrations/immich/sync", () => {
  it("PHO-1: answers 404 while Immich isn't connected", async () => {
    expect((await syncNow()).status).toBe(404);
  });

  it("PHO-1: brings the sync forward for an admin, audited and announced, and refuses everyone else", async () => {
    // Synced a minute ago, so the next sync is 14 minutes off: Sync now brings it to now.
    await db.immichServer.create({
      data: {
        address: "http://127.0.0.1:2283",
        apiKeyEncrypted: "not used here",
        serverVersion: "3.3.5",
        lastSyncedAt: new Date(Date.now() - 60_000),
        nextSyncAt: new Date(Date.now() + 14 * 60_000),
      },
    });
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await syncNow(principal)).status).toBe(403);
    }
    const before = seed.notices.length;
    const response = await syncNow();
    expect(response.status).toBe(202);
    expect(immichConnectionResponseSchema.parse(await response.json()).connection).toMatchObject({
      syncing: true,
    });
    const row = await db.immichServer.findFirstOrThrow();
    expect(row.nextSyncAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await db.auditLog.count({ where: { action: "immich.sync" } })).toBe(1);
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["immich"]);
  });
});
