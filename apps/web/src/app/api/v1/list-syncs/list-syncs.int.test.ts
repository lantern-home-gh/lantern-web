// list-syncs.int.test.ts: list syncs through the API, against the fake Home Assistant served on 127.0.0.1: admins
// only, a token tested, a sync added, listed, synced now, shown in the status, and removed.

// The token must never leave the server: every response and notice in this file is kept and checked for it at the
// end, and so are the audit log and the stored row.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  integrationsStatusSchema,
  listSyncResponseSchema,
  listSyncsResponseSchema,
  listSyncTestResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHomeAssistant } from "../../../../../../../packages/core/src/integrations/home-assistant/test-support";
import {
  serveFakeImmich,
  type ServedFake,
} from "../../../../../../../packages/core/src/integrations/immich/test-support";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../events/test-support";
import { GET as STATUS } from "../integrations/status/route";
import { DELETE } from "./[id]/route";
import { POST as SYNC } from "./[id]/sync/route";
import { GET, POST } from "./route";
import { POST as TEST } from "./test/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const TOKEN = "ha-long-lived-token-9c1e";
const SHOPPING = "todo.shopping_list";
const db = getDb();
const ha = fakeHomeAssistant({
  token: TOKEN,
  lists: { [SHOPPING]: { name: "Shopping List", items: [] } },
});
let served: ServedFake;
let seed: EventSeed;
let listId = "";
/** Every response body in the file, checked for the token at the end. */
const bodies: string[] = [];

/**
 * Calls a route as an admin, keeping the response's body.
 *
 * @param handler - The route.
 * @param method - Its method.
 * @param path - Its path.
 * @param options - The body and path parameters.
 * @param options.body - Sent as JSON.
 * @param options.params - The path's parameters.
 * @returns The status and the parsed body (null for none).
 */
async function asAdmin(
  handler: Parameters<typeof call>[0],
  method: string,
  path: string,
  options: { body?: unknown; params?: Record<string, string> } = {},
): Promise<{ status: number; json: unknown }> {
  const response = await call(handler, method, path, { principal: seed.admin, ...options });
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, json: text === "" ? null : (JSON.parse(text) as unknown) };
}

/**
 * A connection to the served fake.
 *
 * @param token - The token; the right one by default.
 * @returns The service, address, and token.
 */
const connection = (token = TOKEN) => ({
  service: "home_assistant",
  address: `${served.address}/`,
  token,
});

beforeAll(async () => {
  served = await serveFakeImmich(ha.handle);
  seed = await seedCalendar();
  listId = (
    await db.list.create({
      data: { name: "Grocery", color: "coral", icon: "🛒", type: "grocery", sortOrder: 0 },
    })
  ).id;
});

afterAll(async () => {
  await served.close();
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/list-syncs", () => {
  it("is for admins only", async () => {
    const id = "0190f3a0-0000-7000-8000-000000000001";
    for (const [handler, method, path, params] of [
      [GET, "GET", "/api/v1/list-syncs", undefined],
      [POST, "POST", "/api/v1/list-syncs", undefined],
      [TEST, "POST", "/api/v1/list-syncs/test", undefined],
      [DELETE, "DELETE", `/api/v1/list-syncs/${id}`, { id }],
      [SYNC, "POST", `/api/v1/list-syncs/${id}/sync`, { id }],
    ] as const) {
      const body = { ...connection(), listId, remoteListId: SHOPPING };
      expect((await call(handler, method, path, { body, params })).status).toBe(401);
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        expect((await call(handler, method, path, { body, params, principal })).status).toBe(403);
      }
    }
    expect(ha.state.requests).toEqual([]);
  });

  it("LST-6: a test answers the service's lists, or a refused token with its code", async () => {
    const refused = await asAdmin(TEST, "POST", "/api/v1/list-syncs/test", {
      body: connection("wrong"),
    });
    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({ code: "sync_unauthorized" });
    const good = await asAdmin(TEST, "POST", "/api/v1/list-syncs/test", { body: connection() });
    expect(good.status).toBe(200);
    expect(listSyncTestResponseSchema.parse(good.json).lists).toEqual([
      { id: SHOPPING, name: "Shopping List" },
    ]);
    // An address with a user name in it is refused before anything is called.
    const asked = ha.state.requests.length;
    const named = await asAdmin(TEST, "POST", "/api/v1/list-syncs/test", {
      body: { ...connection(), address: "http://me:secret@homeassistant.local:8123" },
    });
    expect(named.status).toBe(400);
    expect(ha.state.requests).toHaveLength(asked);
  });

  it("LST-6: adds a sync, due at once, its token encrypted, its remote list named by the service", async () => {
    const path = "/api/v1/list-syncs";
    const missing = await asAdmin(POST, "POST", path, {
      body: {
        ...connection(),
        listId: "0190f3a0-0000-7000-8000-0000000000ff",
        remoteListId: SHOPPING,
      },
    });
    expect(missing.status).toBe(404);
    const unknown = await asAdmin(POST, "POST", path, {
      body: { ...connection(), listId, remoteListId: "todo.gone" },
    });
    expect(unknown.status).toBe(422);
    expect(unknown.json).toMatchObject({ code: "sync_not_found" });
    const before = seed.notices.length;
    const added = await asAdmin(POST, "POST", path, {
      body: { ...connection(), listId, remoteListId: SHOPPING },
    });
    expect(added.status).toBe(200);
    expect(listSyncResponseSchema.parse(added.json).sync).toMatchObject({
      listId,
      service: "home_assistant",
      address: served.address,
      remoteListId: SHOPPING,
      remoteListName: "Shopping List",
      lastSyncedAt: null,
      errorCode: null,
      syncing: true,
    });
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["list_sync"]);
    const row = await db.listSync.findFirstOrThrow();
    expect(row.tokenEncrypted).toMatch(/^v1\./);
    expect(row.tokenEncrypted).not.toContain(TOKEN);
    // Two syncs into one remote list would undo each other's work.
    const again = await asAdmin(POST, "POST", path, {
      body: { ...connection(), listId, remoteListId: SHOPPING },
    });
    expect(again.status).toBe(409);
    expect(again.json).toMatchObject({ code: "sync_exists" });
  });

  it("LST-6: lists the syncs, syncs one now, and shows it in the status", async () => {
    const listed = listSyncsResponseSchema.parse(
      (await asAdmin(GET, "GET", "/api/v1/list-syncs")).json,
    ).syncs;
    expect(listed).toHaveLength(1);
    const id = listed[0]?.id ?? "";
    await db.listSync.update({
      where: { id },
      data: { nextSyncAt: new Date(Date.now() + 3_600_000) },
    });
    const now = await asAdmin(SYNC, "POST", `/api/v1/list-syncs/${id}/sync`, { params: { id } });
    expect(now.status).toBe(202);
    expect(listSyncResponseSchema.parse(now.json).sync.syncing).toBe(true);
    const missing = "0190f3a0-0000-7000-8000-0000000000ee";
    expect(
      (
        await asAdmin(SYNC, "POST", `/api/v1/list-syncs/${missing}/sync`, {
          params: { id: missing },
        })
      ).status,
    ).toBe(404);
    const status = integrationsStatusSchema.parse(
      (await asAdmin(STATUS, "GET", "/api/v1/integrations/status")).json,
    );
    expect(status.listSyncs).toEqual([
      {
        id,
        service: "home_assistant",
        listName: "Grocery",
        remoteListName: "Shopping List",
        lastSyncedAt: null,
        errorCode: null,
      },
    ]);
  });

  // The worker never claims a deleted list's sync, so one left due (as Sync now above left it) once spun for good.
  it("LST-6: a deleted list's sync has stopped: never syncing, and Sync now refused", async () => {
    const { id } = await db.listSync.findFirstOrThrow();
    await db.list.update({ where: { id: listId }, data: { deletedAt: new Date() } });
    const listed = listSyncsResponseSchema.parse(
      (await asAdmin(GET, "GET", "/api/v1/list-syncs")).json,
    ).syncs;
    expect(listed).toMatchObject([{ id, syncing: false }]);
    const now = await asAdmin(SYNC, "POST", `/api/v1/list-syncs/${id}/sync`, { params: { id } });
    expect(now.status).toBe(409);
    expect(now.json).toMatchObject({ code: "list_deleted" });
  });

  it("LST-6: removes a sync, repeatably, and the token is in no response, notice, or audit entry", async () => {
    const { id } = await db.listSync.findFirstOrThrow();
    for (let time = 0; time < 2; time += 1) {
      expect(
        (await asAdmin(DELETE, "DELETE", `/api/v1/list-syncs/${id}`, { params: { id } })).status,
      ).toBe(204);
    }
    expect(await db.listSync.count()).toBe(0);
    for (const body of bodies) expect(body).not.toContain(TOKEN);
    expect(JSON.stringify(seed.notices)).not.toContain(TOKEN);
    const audits = await db.auditLog.findMany({ where: { action: { startsWith: "list_sync." } } });
    expect(audits.map((entry) => entry.action).sort()).toEqual([
      "list_sync.create",
      "list_sync.remove",
      "list_sync.sync",
    ]);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
  });
});
