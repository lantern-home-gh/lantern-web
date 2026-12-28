// route.int.test.ts: the points ledger's routes: an adult's bonus or penalty (POST /points/adjustments), a member's
// balance and ledger (GET /members/:id/balance and /ledger), and the ledger's rules underneath.

// Adults adjust and children, the contributor, and a display without a PIN can't; a balance is the sum of the entries;
// the ledger pages newest first; a reversal may take a balance below zero; concurrent writes all land; and the
// database refuses to change or delete an entry.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { appendPoints, getDb } from "@app/core";
import { balanceSchema, ledgerResponseSchema, pointEntrySchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET as balance } from "../../members/[id]/balance/route";
import { GET as ledger } from "../../members/[id]/ledger/route";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const adjust = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/points/adjustments", { principal, body });
const balanceOf = async (id: string) =>
  balanceSchema.parse(
    await (
      await call(balance, "GET", `/api/v1/members/${id}/balance`, {
        principal: seed.display,
        params: { id },
      })
    ).json(),
  ).balance;

describe("the points ledger", () => {
  it("answers 401 without credentials and refuses a child, the contributor, and a display without a PIN", async () => {
    const body = { memberId: seed.ids.child, delta: 5, note: "Tidied up" };
    expect((await call(POST, "POST", "/api/v1/points/adjustments", { body })).status).toBe(401);
    expect(await (await adjust(body, seed.child)).json()).toMatchObject({ code: "forbidden" });
    expect((await adjust(body, seed.contributor)).status).toBe(403);
    expect(await (await adjust(body, seed.display)).json()).toMatchObject({ code: "pin_required" });
    expect(await balanceOf(seed.ids.child)).toBe(0);
  });

  it("RWD-2: adds a bonus and a penalty with notes, audited, announced, and summed into the balance", async () => {
    const before = seed.notices.length;
    const bonus = await adjust({ memberId: seed.ids.child, delta: 10, note: "Tidied up" });
    expect(bonus.status).toBe(201);
    expect(pointEntrySchema.parse(await bonus.json())).toMatchObject({
      delta: 10,
      reason: "bonus",
      note: "Tidied up",
    });
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["points"]);
    const penalty = await adjust(
      { memberId: seed.ids.child, delta: -3, note: "Late again" },
      seed.admin,
    );
    expect(pointEntrySchema.parse(await penalty.json()).reason).toBe("penalty");
    expect(await balanceOf(seed.ids.child)).toBe(7);
    expect(await db.auditLog.count({ where: { action: "points.adjust" } })).toBe(2);
  });

  it("refuses a zero, a missing note, and an unknown member", async () => {
    expect((await adjust({ memberId: seed.ids.child, delta: 0, note: "Nothing" })).status).toBe(
      400,
    );
    expect((await adjust({ memberId: seed.ids.child, delta: 2, note: " " })).status).toBe(400);
    expect(
      (await adjust({ memberId: "0190f3a0-0000-7000-8000-0000000000ff", delta: 2, note: "Who?" }))
        .status,
    ).toBe(404);
    const id = "0190f3a0-0000-7000-8000-0000000000ff";
    expect(
      (
        await call(balance, "GET", `/api/v1/members/${id}/balance`, {
          principal: seed.admin,
          params: { id },
        })
      ).status,
    ).toBe(404);
  });

  it("RWD-2: pages the ledger newest first", async () => {
    const id = seed.ids.child;
    const page = async (query: Record<string, string>) =>
      ledgerResponseSchema.parse(
        await (
          await call(
            ledger,
            "GET",
            `/api/v1/members/${id}/ledger?${new URLSearchParams(query).toString()}`,
            { principal: seed.child, params: { id } },
          )
        ).json(),
      );
    const first = await page({ limit: "1" });
    expect(first.entries.map((entry) => entry.delta)).toEqual([-3]);
    expect(first.nextBefore).not.toBeNull();
    const second = await page({ limit: "5", before: first.nextBefore ?? "" });
    expect(second.entries.map((entry) => entry.delta)).toEqual([10]);
    expect(second.nextBefore).toBeNull();
  });

  // Points already spent, then the chore that earned them undone: the balance goes below zero, plainly (RWD-1).
  it("RWD-1: takes a balance below zero with a reversal, rather than refusing it", async () => {
    await db.$transaction((tx) =>
      appendPoints(tx, seed.admin, { memberId: seed.ids.child, delta: -20, reason: "reversal" }),
    );
    expect(await balanceOf(seed.ids.child)).toBe(-13);
  });

  // Each write locks the member's row, so many at once queue rather than collide.
  it("RWD-2: lands every one of many writes at once to one member's points", async () => {
    const before = await balanceOf(seed.ids.adult);
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        adjust({ memberId: seed.ids.adult, delta: 1, note: `Round ${String(index)}` }, seed.admin),
      ),
    );
    expect(responses.every((response) => response.status === 201)).toBe(true);
    expect(await balanceOf(seed.ids.adult)).toBe(before + 12);
  });

  it("RWD-2: refuses to change or delete an entry, in the database itself", async () => {
    const entry = await db.pointEntry.findFirstOrThrow({ where: { memberId: seed.ids.child } });
    await expect(
      db.pointEntry.update({ where: { id: entry.id }, data: { delta: 1000 } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.pointEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
  });
});
