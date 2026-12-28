// plan.int.test.ts: the free plan keeps one wall display working: a second pairing is refused, a display paired
// beyond it after a move from Full is refused everything, and revoking the first brings the next in.

import { NOT_IN_PLAN } from "@app/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { getDevice, listDevices, principalFromDevice, revokeDevice } from "./devices";
import { approvePairingCode, createPairingCode, pollPairingCode } from "./pairing";

const db = getDb();
let admin: Principal;

beforeAll(async () => {
  await db.household.create({ data: { name: "The Does", timezone: "UTC", locale: "en" } });
  const jo = await db.member.create({
    data: { name: "Jo", color: "coral", role: "admin", sortOrder: 0 },
  });
  admin = { kind: "user", userId: "u-jo", memberId: jo.id, role: "admin" };
});

afterEach(() => {
  delete process.env.APP_PLAN;
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * Pairs a display as an admin would, and returns its id and token.
 *
 * @param name - Its name.
 * @param nonce - A nonce of its own, so each pairing is a different display.
 * @returns The device's id and the token its poll received.
 */
async function pair(name: string, nonce: string): Promise<{ id: string; token: string }> {
  const { code } = await createPairingCode(db, { nonce, viewportWidth: 1920 });
  const device = await approvePairingCode(db, admin, code, { name });
  const poll = await pollPairingCode(db, code, nonce);
  if (poll.status !== "approved") throw new Error("Not approved.");
  return { id: device.id, token: poll.token };
}

/**
 * The principal a display's token resolves to.
 *
 * @param token - The display's token.
 * @returns Its principal.
 */
async function resolve(token: string): Promise<Principal> {
  const principal = await principalFromDevice(new Headers({ cookie: `lantern.device=${token}` }));
  if (principal === null) throw new Error("Didn't resolve.");
  return principal;
}

describe("HOST-1: one wall display on the free plan", () => {
  it("refuses a second pairing, and after a move from Full keeps only the first working", async () => {
    process.env.APP_PLAN = "free";
    const kitchen = await pair("Kitchen", "k".repeat(40));
    const { code } = await createPairingCode(db, { nonce: "h".repeat(40), viewportWidth: 1920 });
    await expect(approvePairingCode(db, admin, code, { name: "Hallway" })).rejects.toMatchObject({
      code: NOT_IN_PLAN,
    });

    // On Full, a second pairs; back on free, the second is beyond the plan.
    process.env.APP_PLAN = "full";
    const hallway = await pair("Hallway", "x".repeat(40));
    expect((await resolve(hallway.token)).kind).toBe("device");
    process.env.APP_PLAN = "free";
    const over = await resolve(hallway.token);
    expect(over).toMatchObject({ overPlan: true });
    expect(() => {
      authorize(over, "records.read");
    }).toThrow(expect.objectContaining({ code: NOT_IN_PLAN }));
    expect(await resolve(kitchen.token)).not.toHaveProperty("overPlan");
    expect((await getDevice(db, over, hallway.id)).overPlan).toBe(true);
    const listed = await listDevices(db, admin);
    expect(listed.find((device) => device.id === kitchen.id)?.overPlan).toBe(false);
    expect(listed.find((device) => device.id === hallway.id)?.overPlan).toBe(true);

    // Revoking the first brings the second within the plan at once.
    await revokeDevice(db, admin, kitchen.id);
    expect(await resolve(hallway.token)).not.toHaveProperty("overPlan");
  });
});
