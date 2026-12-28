// subscribe.int.test.ts: subscribing to a calendar through the API, against a local HTTP server that stands in for
// iCloud: admins only; a link that doesn't work is a 422 with its reason.

// The calendar lists with its sync status and never its link; Sync now reports a failure as a status; its sync interval
// can be set; its hidden events are listed; a feed can be renamed, hidden, and unsubscribed, which removes its events.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
// The fake iCloud runs on 127.0.0.1, which the SSRF guard blocks unless the host is allowlisted (SPEC Section 9).
process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { getDb } from "@app/core";
import { calendarSchema, calendarsResponseSchema, eventSchema } from "@app/shared";
import * as z from "zod";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "./[id]/route";
import { GET as HIDDEN } from "./[id]/hidden-events/route";
import { POST as SYNC } from "./[id]/sync/route";
import { GET } from "./route";
import { POST as SUBSCRIBE } from "./subscribe/route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

const FIXTURE = readFileSync(
  new URL(
    "../../../../../../../packages/core/src/feeds/fixtures/icloud-family.ics",
    import.meta.url,
  ),
  "utf8",
);
const served = { status: 200 };
let server: http.Server;
let link = "";
let seed: Seed;
let id = "";

beforeAll(async () => {
  server = http.createServer((request, response) => {
    if (served.status !== 200 || request.url !== "/family.ics") {
      response.writeHead(request.url === "/family.ics" ? served.status : 404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/calendar" }).end(FIXTURE);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  link = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/family.ics`;
  seed = await seedHousehold();
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await getDb().$disconnect();
});

const body = () => ({ name: "Riveras on iCloud", color: "sky", link });

describe("POST /api/v1/calendars/subscribe", () => {
  it("is for admins only", async () => {
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect(
        (await call(SUBSCRIBE, "POST", "/api/v1/calendars/subscribe", { principal, body: body() }))
          .status,
      ).toBe(403);
    }
  });

  it("refuses a link that doesn't work, with its reason", async () => {
    for (const [badLink, code] of [
      ["ftp://example.org/cal.ics", "invalid_link"],
      [link.replace("family", "missing"), "not_found"],
    ] as const) {
      const response = await call(SUBSCRIBE, "POST", "/api/v1/calendars/subscribe", {
        principal: seed.admin,
        body: { ...body(), link: badLink },
      });
      expect(response.status).toBe(422);
      expect(((await response.json()) as { code: string }).code).toBe(code);
    }
  });

  it("subscribes, and lists the calendar with its status but never its link", async () => {
    const response = await call(SUBSCRIBE, "POST", "/api/v1/calendars/subscribe", {
      principal: seed.admin,
      body: body(),
    });
    expect(response.status).toBe(201);
    const calendar = calendarSchema.parse(await response.json());
    id = calendar.id;
    expect(calendar).toMatchObject({
      kind: "feed",
      name: "Riveras on iCloud",
      subscription: { host: "127.0.0.1", provider: "other", errorCode: null },
    });
    expect(calendar.subscription?.lastSyncedAt).not.toBeNull();
    const list = await call(GET, "GET", "/api/v1/calendars", { principal: seed.admin });
    const text = await list.text();
    expect(text).not.toContain("family.ics");
    expect(calendarsResponseSchema.parse(JSON.parse(text)).map((c) => c.kind)).toContain("feed");
    expect(await getDb().event.count({ where: { calendarId: id, deletedAt: null } })).toBe(10);
  });
});

describe("POST /api/v1/calendars/:id/sync", () => {
  it("reports a failing link as the calendar's status, and recovers", async () => {
    served.status = 404;
    const failed = await call(SYNC, "POST", `/api/v1/calendars/${id}/sync`, {
      principal: seed.admin,
      params: { id },
    });
    expect(failed.status).toBe(200);
    expect(calendarSchema.parse(await failed.json()).subscription?.errorCode).toBe("not_found");
    served.status = 200;
    const healthy = await call(SYNC, "POST", `/api/v1/calendars/${id}/sync`, {
      principal: seed.admin,
      params: { id },
    });
    expect(calendarSchema.parse(await healthy.json()).subscription?.errorCode).toBeNull();
  });

  it("is for admins, and only for subscribed calendars", async () => {
    expect(
      (
        await call(SYNC, "POST", `/api/v1/calendars/${id}/sync`, {
          principal: seed.adult,
          params: { id },
        })
      ).status,
    ).toBe(403);
    const local = await getDb().calendar.create({ data: { name: "Home", color: "slate" } });
    expect(
      (
        await call(SYNC, "POST", `/api/v1/calendars/${local.id}/sync`, {
          principal: seed.admin,
          params: { id: local.id },
        })
      ).status,
    ).toBe(404);
  });
});

describe("a subscribed calendar's sync interval (CAL-6)", () => {
  it("is set by an admin, only on a subscribed calendar, and only within bounds", async () => {
    const set = await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { syncIntervalMinutes: 60 },
    });
    expect(calendarSchema.parse(await set.json()).subscription?.intervalMinutes).toBe(60);
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
          principal: seed.adult,
          params: { id },
          body: { syncIntervalMinutes: 5 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
          principal: seed.admin,
          params: { id },
          body: { syncIntervalMinutes: 2 },
        })
      ).status,
    ).toBe(400);
    const local = await getDb().calendar.findFirstOrThrow({ where: { kind: "local" } });
    const refused = await call(PATCH, "PATCH", `/api/v1/calendars/${local.id}`, {
      principal: seed.admin,
      params: { id: local.id },
      body: { syncIntervalMinutes: 30 },
    });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "not_subscribed" });
  });
});

describe("GET /api/v1/calendars/:id/hidden-events (CAL-7)", () => {
  it("lists the calendar's hidden series to anyone in the household, and nothing to a stranger", async () => {
    const list = async () =>
      z.array(eventSchema).parse(
        await (
          await call(HIDDEN, "GET", `/api/v1/calendars/${id}/hidden-events`, {
            principal: seed.display,
            params: { id },
          })
        ).json(),
      );
    expect(await list()).toEqual([]);
    await getDb().event.updateMany({
      where: { calendarId: id, title: "Soccer practice" },
      data: { hidden: true },
    });
    expect((await list()).map((event) => [event.title, event.hidden])).toEqual([
      ["Soccer practice", true],
    ]);
    expect(
      (
        await call(HIDDEN, "GET", `/api/v1/calendars/${id}/hidden-events`, {
          params: { id },
        })
      ).status,
    ).toBe(401);
    const unknown = "0190f3a0-0000-7000-8000-000000000000";
    expect(
      (
        await call(HIDDEN, "GET", `/api/v1/calendars/${unknown}/hidden-events`, {
          principal: seed.admin,
          params: { id: unknown },
        })
      ).status,
    ).toBe(404);
  });
});

describe("a subscribed calendar in Settings", () => {
  it("can be renamed and hidden, and unsubscribing removes its events", async () => {
    const renamed = await call(PATCH, "PATCH", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { name: "Family (iCloud)", visible: false },
    });
    expect(calendarSchema.parse(await renamed.json())).toMatchObject({
      name: "Family (iCloud)",
      visible: false,
    });
    const removed = await call(DELETE, "DELETE", `/api/v1/calendars/${id}`, {
      principal: seed.admin,
      params: { id },
    });
    expect(removed.status).toBe(204);
    expect(await getDb().event.count({ where: { calendarId: id, deletedAt: null } })).toBe(0);
  });
});
