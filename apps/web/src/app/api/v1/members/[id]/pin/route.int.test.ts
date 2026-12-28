// route.int.test.ts: PUT /api/v1/members/:id/pin: 401 without credentials; an admin sets any adult's PIN and an adult
// their own (204); the adult can't set another's, the child, contributor, and display none at all (403).

// A child can't have one (422); a bad PIN is 400.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, verifyPin, type Principal } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../test-support";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

/**
 * Sends a PIN for a member.
 *
 * @param principal - Who sends it; none for anonymous.
 * @param id - The member.
 * @param pin - The PIN.
 * @returns The response.
 */
function put(principal: Principal | undefined, id: string, pin: string): Promise<Response> {
  return call(PUT, "PUT", `/api/v1/members/${id}/pin`, {
    ...(principal === undefined ? {} : { principal }),
    params: { id },
    body: { pin },
  });
}

describe("PUT /api/v1/members/:id/pin", () => {
  it("MEM-1: who may set whose PIN", async () => {
    expect((await put(undefined, seed.ids.adult, "1234")).status).toBe(401);
    expect((await put(seed.adult, seed.ids.admin, "1234")).status).toBe(403);
    expect((await put(seed.child, seed.ids.child, "1234")).status).toBe(403);
    expect((await put(seed.contributor, seed.ids.contributor, "1234")).status).toBe(403);
    const display = await put(seed.display, seed.ids.adult, "1234");
    expect(display.status).toBe(403);
    expect(await display.json()).toMatchObject({ code: "pin_required" });
    const child = await put(seed.admin, seed.ids.child, "1234");
    expect(child.status).toBe(422);
    expect(await child.json()).toMatchObject({ code: "pin_not_allowed" });
  });

  it("sets the PIN for an admin or the adult themselves, and rejects letters or 3 digits", async () => {
    expect((await put(seed.admin, seed.ids.adult, "12a4")).status).toBe(400);
    expect((await put(seed.admin, seed.ids.adult, "123")).status).toBe(400);

    expect((await put(seed.admin, seed.ids.adult, "1234")).status).toBe(204);
    expect((await put(seed.adult, seed.ids.adult, "567890")).status).toBe(204);

    const pin = await getDb().memberPin.findUniqueOrThrow({ where: { memberId: seed.ids.adult } });
    expect(await verifyPin("567890", pin.pinHash)).toBe(true);
    expect(await verifyPin("1234", pin.pinHash)).toBe(false);
  });
});
