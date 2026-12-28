// route.int.test.ts: GET, PATCH, and DELETE /api/v1/members/:id: 401 without credentials; anyone signed in reads one
// member; only an admin changes or deactivates one (403 for the adult, child, contributor, and display).

// The last-admin guard answers 409; an unknown id is 404 and a malformed one 400.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { memberSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../test-support";
import { DELETE, GET, PATCH } from "./route";

vi.mock("@/server/principal", () => import("../test-support"));

const UNKNOWN = "00000000-0000-7000-8000-000000000000";
let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/members/:id", () => {
  it("answers 401 without credentials, 400 for a malformed id, 404 for an unknown one", async () => {
    const id = seed.ids.child;
    expect((await call(GET, "GET", `/api/v1/members/${id}`, { params: { id } })).status).toBe(401);
    expect(
      (
        await call(GET, "GET", "/api/v1/members/kit", {
          principal: seed.child,
          params: { id: "kit" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(GET, "GET", `/api/v1/members/${UNKNOWN}`, {
          principal: seed.child,
          params: { id: UNKNOWN },
        })
      ).status,
    ).toBe(404);
  });

  it("returns the member to any member or display", async () => {
    const id = seed.ids.adult;
    for (const principal of [seed.child, seed.display]) {
      const response = await call(GET, "GET", `/api/v1/members/${id}`, {
        principal,
        params: { id },
      });

      expect(response.status).toBe(200);
      expect(memberSchema.parse(await response.json())).toMatchObject({ id, name: "Sam" });
    }
  });
});

describe("PATCH /api/v1/members/:id", () => {
  it("MEM-1: refuses everyone but an admin, before looking the member up", async () => {
    const id = seed.ids.child;
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(PATCH, "PATCH", `/api/v1/members/${id}`, {
        principal,
        params: { id },
        body: { name: "Kit D" },
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "admin_only" });
    }
    const unknown = await call(PATCH, "PATCH", `/api/v1/members/${UNKNOWN}`, {
      principal: seed.adult,
      params: { id: UNKNOWN },
      body: { name: "x" },
    });
    expect(unknown.status).toBe(403);
  });

  it("changes the member for an admin, rejects a bad body, and 404s an unknown id", async () => {
    const id = seed.ids.child;
    const bad = await call(PATCH, "PATCH", `/api/v1/members/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { birthday: "yesterday" },
    });
    expect(bad.status).toBe(400);

    const response = await call(PATCH, "PATCH", `/api/v1/members/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { name: "Kit D", avatarEmoji: "🐸", birthday: "2018-02-28" },
    });

    expect(response.status).toBe(200);
    const member = memberSchema.parse(await response.json());
    expect(member).toMatchObject({ name: "Kit D", avatarEmoji: "🐸" });
    expect(member.birthday?.toString()).toBe("2018-02-28");
    const unknown = await call(PATCH, "PATCH", `/api/v1/members/${UNKNOWN}`, {
      principal: seed.admin,
      params: { id: UNKNOWN },
      body: { name: "x" },
    });
    expect(unknown.status).toBe(404);
  });

  it("THM-3: sets and clears a buddy from the set, and refuses one outside it", async () => {
    const id = seed.ids.child;
    const patch = (buddyId: string | null) =>
      call(PATCH, "PATCH", `/api/v1/members/${id}`, {
        principal: seed.admin,
        params: { id },
        body: { buddyId },
      });
    const set = await patch("owl");
    expect(set.status).toBe(200);
    expect(memberSchema.parse(await set.json()).buddyId).toBe("owl");
    expect((await patch("unicorn")).status).toBe(400);
    const cleared = await patch(null);
    expect(memberSchema.parse(await cleared.json()).buddyId).toBeNull();
  });

  it("MEM-1: answers 409 last_admin for demoting the only admin", async () => {
    const id = seed.ids.admin;

    const response = await call(PATCH, "PATCH", `/api/v1/members/${id}`, {
      principal: seed.admin,
      params: { id },
      body: { role: "adult" },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "last_admin" });
  });
});

describe("DELETE /api/v1/members/:id", () => {
  it("MEM-1: refuses everyone but an admin, and the last admin's own deactivation", async () => {
    const id = seed.ids.adult;
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(DELETE, "DELETE", `/api/v1/members/${id}`, {
        principal,
        params: { id },
      });

      expect(response.status).toBe(403);
    }
    const self = await call(DELETE, "DELETE", `/api/v1/members/${seed.ids.admin}`, {
      principal: seed.admin,
      params: { id: seed.ids.admin },
    });
    expect(self.status).toBe(409);
  });

  it("deactivates the member and answers 204; the member stays, inactive", async () => {
    const id = seed.ids.adult;

    const response = await call(DELETE, "DELETE", `/api/v1/members/${id}`, {
      principal: seed.admin,
      params: { id },
    });

    expect(response.status).toBe(204);
    expect(await getDb().member.findUniqueOrThrow({ where: { id } })).toMatchObject({
      active: false,
      userId: "user-sam",
    });
  });
});
