// keys.int.test.ts: GET /api/v1/settings/keys and POST /api/v1/settings/keys/reset: admins only (401 without a session,
// 403 for an adult, a child, and a display).

// A push pair sealed under another APP_SECRET_KEY reads as unreadable, a member asking for it to subscribe gets 409
// keys_unreadable, and the admin's reset replaces it once (#1942).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { deriveKey, encryptSecret, getDb } from "@app/core";
import { keyHealthSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as PUSH_KEY } from "../../push/key/route";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { POST } from "./reset/route";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
const db = getDb();

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/settings/keys", () => {
  it("is for admins only", async () => {
    expect((await call(GET, "GET", "/api/v1/settings/keys")).status).toBe(401);
    expect((await call(POST, "POST", "/api/v1/settings/keys/reset")).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/settings/keys", { principal })).status).toBe(403);
      expect((await call(POST, "POST", "/api/v1/settings/keys/reset", { principal })).status).toBe(
        403,
      );
    }
  });

  it("says a pair sealed under another key is unreadable, refuses it to a browser, and resets it once", async () => {
    // A push pair as a restore under another APP_SECRET_KEY leaves it: readable only under that key.
    await db.pushKey.deleteMany({});
    await db.pushKey.create({
      data: {
        publicKey: "BOldPublicKey",
        privateKeyEncrypted: encryptSecret(deriveKey("another key", "vapid-private-key"), "old"),
      },
    });
    const read = await call(GET, "GET", "/api/v1/settings/keys", { principal: seed.admin });
    expect(keyHealthSchema.parse(await read.json())).toEqual({ push: "unreadable", links: "none" });

    const asked = await call(PUSH_KEY, "GET", "/api/v1/push/key", { principal: seed.adult });
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: "keys_unreadable" });

    const reset = await call(POST, "POST", "/api/v1/settings/keys/reset", {
      principal: seed.admin,
    });
    expect(keyHealthSchema.parse(await reset.json())).toEqual({ push: "ok", links: "none" });
    expect((await db.pushKey.findFirstOrThrow()).publicKey).not.toBe("BOldPublicKey");
    expect(await db.auditLog.count({ where: { action: "push.rotate_key" } })).toBe(1);
    // Again: the pair reads now, so nothing more is replaced.
    await call(POST, "POST", "/api/v1/settings/keys/reset", { principal: seed.admin });
    expect(await db.auditLog.count({ where: { action: "push.rotate_key" } })).toBe(1);
  });
});
