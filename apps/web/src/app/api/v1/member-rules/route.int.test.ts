// route.int.test.ts: /api/v1/member-rules: admins add, change, reorder, and remove keyword rules (401 without
// credentials, 403 for anyone else, 422 for a pattern RE2 can't use or an unknown member).

// Every write publishes `member_rule` and `event` notices; and the events API applies the rules between members chosen
// by hand and the calendar's defaults.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import {
  memberRuleSchema,
  memberRulesResponseSchema,
  occurrencesResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as EVENTS, POST as CREATE_EVENT } from "../events/route";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const rules = async () =>
  memberRulesResponseSchema.parse(
    await (await call(GET, "GET", "/api/v1/member-rules", { principal: seed.display })).json(),
  );

describe("POST /api/v1/member-rules", () => {
  it("answers 401 without credentials, 403 for anyone but an admin, and 422 for a bad pattern or member", async () => {
    const body = { pattern: "soccer", memberIds: [seed.ids.child] };
    expect((await call(POST, "POST", "/api/v1/member-rules", { body })).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
      expect((await call(POST, "POST", "/api/v1/member-rules", { principal, body })).status).toBe(
        403,
      );
    }
    const backreference = await call(POST, "POST", "/api/v1/member-rules", {
      principal: seed.admin,
      body: { pattern: "(a)\\1", matchType: "regex", memberIds: [seed.ids.child] },
    });
    expect(backreference.status).toBe(422);
    expect(await backreference.json()).toMatchObject({ code: "invalid_pattern" });
    const stranger = await call(POST, "POST", "/api/v1/member-rules", {
      principal: seed.admin,
      body: { pattern: "soccer", memberIds: ["0190f3a0-0000-7000-8000-000000000000"] },
    });
    expect(stranger.status).toBe(422);
    expect(await rules()).toEqual([]);
  });

  it("adds rules last unless placed, and publishes notices that also refresh events", async () => {
    const before = seed.notices.length;
    const soccer = memberRuleSchema.parse(
      await (
        await call(POST, "POST", "/api/v1/member-rules", {
          principal: seed.admin,
          body: { pattern: "soccer", memberIds: [seed.ids.child] },
        })
      ).json(),
    );
    expect(soccer).toMatchObject({ matchType: "contains", priority: 0 });
    expect(await noticeNumber(seed, before + 1)).toEqual({
      entities: ["member_rule", "event"],
      ids: [soccer.id],
    });
    await call(POST, "POST", "/api/v1/member-rules", {
      principal: seed.admin,
      body: { pattern: "practice", memberIds: [seed.ids.admin] },
    });
    await call(POST, "POST", "/api/v1/member-rules", {
      principal: seed.admin,
      body: { pattern: "^swim", matchType: "regex", memberIds: [seed.ids.admin], priority: 0 },
    });
    expect((await rules()).map((rule) => [rule.pattern, rule.priority])).toEqual([
      ["^swim", 0],
      ["soccer", 1],
      ["practice", 2],
    ]);
  });
});

describe("the events API with rules", () => {
  it("assigns by rule unless members were chosen by hand, and falls back to the calendar's members", async () => {
    const at = (hour: number) => ({
      allDay: false as const,
      start: `2026-09-07T${String(hour).padStart(2, "0")}:00:00Z`,
      end: `2026-09-07T${String(hour).padStart(2, "0")}:30:00Z`,
      tzid: "Europe/London",
    });
    for (const [title, hour, memberIds] of [
      ["Soccer practice", 9, undefined],
      ["Piano practice", 10, undefined],
      ["Soccer final", 11, [seed.ids.adult]],
      ["Dentist", 12, undefined],
    ] as const) {
      await call(CREATE_EVENT, "POST", "/api/v1/events", {
        principal: seed.admin,
        body: { title, when: at(hour), ...(memberIds === undefined ? {} : { memberIds }) },
      });
    }
    const found = occurrencesResponseSchema.parse(
      await (
        await call(
          EVENTS,
          "GET",
          "/api/v1/events?start=2026-09-07T00:00:00Z&end=2026-09-08T00:00:00Z",
          { principal: seed.display },
        )
      ).json(),
    );
    expect(found.map((occurrence) => [occurrence.title, occurrence.memberIds])).toEqual([
      ["Soccer practice", [seed.ids.child]],
      ["Piano practice", [seed.ids.admin]],
      ["Soccer final", [seed.ids.adult]],
      ["Dentist", [seed.ids.adult]],
    ]);
  });
});

describe("PATCH and DELETE /api/v1/member-rules/:id", () => {
  it("moves, changes, and removes rules for admins only, renumbering the rest", async () => {
    const [swim, soccer] = await rules();
    if (swim === undefined || soccer === undefined) throw new Error("The rules are there.");
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/member-rules/${soccer.id}`, {
          principal: seed.adult,
          params: { id: soccer.id },
          body: { priority: 5 },
        })
      ).status,
    ).toBe(403);
    const moved = await call(PATCH, "PATCH", `/api/v1/member-rules/${soccer.id}`, {
      principal: seed.admin,
      params: { id: soccer.id },
      body: { priority: 5, pattern: "football", memberIds: [seed.ids.adult] },
    });
    expect(memberRuleSchema.parse(await moved.json())).toMatchObject({
      pattern: "football",
      priority: 2,
      memberIds: [seed.ids.adult],
    });
    expect(
      (
        await call(PATCH, "PATCH", `/api/v1/member-rules/${swim.id}`, {
          principal: seed.admin,
          params: { id: swim.id },
          body: { pattern: "(?=x)" },
        })
      ).status,
    ).toBe(422);

    expect(
      (
        await call(DELETE, "DELETE", `/api/v1/member-rules/${swim.id}`, {
          principal: seed.display,
          params: { id: swim.id },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(DELETE, "DELETE", `/api/v1/member-rules/${swim.id}`, {
          principal: seed.admin,
          params: { id: swim.id },
        })
      ).status,
    ).toBe(204);
    expect((await rules()).map((rule) => [rule.pattern, rule.priority])).toEqual([
      ["practice", 0],
      ["football", 1],
    ]);
    expect(
      (
        await call(DELETE, "DELETE", `/api/v1/member-rules/${swim.id}`, {
          principal: seed.admin,
          params: { id: swim.id },
        })
      ).status,
    ).toBe(404);
  });
});
