// route.int.test.ts: GET and POST /api/v1/members: 401 without credentials; every member and display may list, a login
// without a member may not; only an admin may add (403 for the adult, child, contributor, and display).

// The new member answers 201 and lands last in the order.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { memberSchema, membersResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { call, seedHousehold, type Seed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/members", () => {
  it("answers 401 without credentials and 403 for a login without an active member", async () => {
    expect((await call(GET, "GET", "/api/v1/members")).status).toBe(401);

    const unlinked = await call(GET, "GET", "/api/v1/members", {
      principal: { kind: "user", userId: "u-x", memberId: null, role: null },
    });
    expect(unlinked.status).toBe(403);
  });

  it("lists the members in display order for every column of the table", async () => {
    for (const principal of [seed.admin, seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/members", { principal });

      expect(response.status).toBe(200);
      const members = membersResponseSchema.parse(await response.json());
      expect(members.map((m) => m.name)).toEqual(["Jo", "Sam", "Kit", "Gran"]);
      expect(members[0]).toMatchObject({ email: "jo@example.com", hasPin: true, role: "admin" });
    }
  });

  it("filters by active, and rejects a value that isn't a boolean", async () => {
    await getDb().member.update({ where: { id: seed.ids.contributor }, data: { active: false } });

    const active = await call(GET, "GET", "/api/v1/members?active=true", {
      principal: seed.display,
    });
    const inactive = await call(GET, "GET", "/api/v1/members?active=false", {
      principal: seed.display,
    });
    const bad = await call(GET, "GET", "/api/v1/members?active=maybe", { principal: seed.display });

    expect(membersResponseSchema.parse(await active.json()).map((m) => m.name)).toEqual([
      "Jo",
      "Sam",
      "Kit",
    ]);
    expect(membersResponseSchema.parse(await inactive.json()).map((m) => m.name)).toEqual(["Gran"]);
    expect(bad.status).toBe(400);
    await getDb().member.update({ where: { id: seed.ids.contributor }, data: { active: true } });
  });
});

describe("POST /api/v1/members", () => {
  const body = { name: "Alex", color: "teal", role: "adult", birthday: "1990-05-04" };

  it("MEM-1: refuses everyone but an admin", async () => {
    expect((await call(POST, "POST", "/api/v1/members", { body })).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(POST, "POST", "/api/v1/members", { principal, body });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "admin_only" });
    }
  });

  it("rejects a bad body, and creates the member last in the order", async () => {
    const bad = await call(POST, "POST", "/api/v1/members", {
      principal: seed.admin,
      body: { ...body, color: "beige" },
    });
    expect(bad.status).toBe(400);

    const response = await call(POST, "POST", "/api/v1/members", { principal: seed.admin, body });

    expect(response.status).toBe(201);
    const member = memberSchema.parse(await response.json());
    expect(member).toMatchObject({
      name: "Alex",
      role: "adult",
      sortOrder: 4,
      email: null,
      hasPin: false,
    });
    expect(member.birthday?.toString()).toBe("1990-05-04");
  });
});
