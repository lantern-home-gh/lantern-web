// receipt-privacy.int.test.ts: a receipt import is its importer's alone: listed, read, and applied by them, and by no
// other adult, no admin, and no display, even with a PIN; every other import is still every adult's to review.

// Guards #1758: the imports' reads checked only `activities.write`, so a receipt's spending (budget data, private to its
// adult under BUD-1) reached every adult and an elevated display, and another adult could apply it into their budget.

import {
  DEFAULT_DISPLAY_PERMISSIONS,
  proposalsSchema,
  Temporal,
  type AiApplyBody,
  type Proposals,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import type { Principal } from "../principal";
import { applyAiImport } from "./apply";
import { getAiImport, listAiImports } from "./imports";

const db = getDb();
const ids = { alex: "", sam: "", jo: "", receipt: "", letter: "", email: "" };
let alex: Principal = { kind: "anonymous" };
let sam: Principal = { kind: "anonymous" };
let jo: Principal = { kind: "anonymous" };
let elevated: Principal = { kind: "anonymous" };
const display: Principal = {
  kind: "device",
  deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
  permissions: DEFAULT_DISPLAY_PERMISSIONS,
};

/**
 * Proposals with the spending given and nothing else.
 *
 * @param spending - The receipt's lines, if any.
 * @returns The proposals, encoded as stored.
 */
function stored(spending: Proposals["spending"] = []): object {
  return proposalsSchema.encode({ events: [], listItems: [], meals: [], spending });
}

/** One receipt line. */
const LINE = {
  payee: "Corner shop",
  date: Temporal.PlainDate.from("2026-11-02"),
  amount: 1_234,
  categoryId: null,
  parts: [],
};

/** Applying nothing but the receipt's one line, or nothing from it at all. */
const SPENDING: AiApplyBody = {
  events: [],
  listItems: [],
  meals: [],
  // Never written: every apply of it here is refused before a category is looked at.
  spending: [{ ...LINE, index: 0, categoryId: "0190f3a0-0000-7000-8000-0000000000c1" }],
};
const NOTHING: AiApplyBody = { events: [], listItems: [], meals: [], spending: [] };

beforeAll(async () => {
  await db.household.create({
    data: { name: "Rivera", timezone: "Europe/London", settings: { budget: true } },
  });
  ids.alex = (await db.member.create({ data: { name: "Alex", color: "mint", role: "adult" } })).id;
  ids.sam = (await db.member.create({ data: { name: "Sam", color: "sky", role: "adult" } })).id;
  ids.jo = (await db.member.create({ data: { name: "Jo", color: "lime", role: "admin" } })).id;
  alex = { kind: "user", userId: "user-alex", memberId: ids.alex, role: "adult" };
  sam = { kind: "user", userId: "user-sam", memberId: ids.sam, role: "adult" };
  jo = { kind: "user", userId: "user-jo", memberId: ids.jo, role: "admin" };
  elevated = {
    kind: "device-elevated",
    deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
    memberId: ids.jo,
    role: "admin",
  };
  const create = async (data: {
    inputType: "pdf" | "text" | "email";
    input: string;
    startedByMemberId: string | null;
    proposals: object;
  }) => (await db.aiImport.create({ data: { ...data, status: "ready" } })).id;
  // Oldest first: the email, Sam's letter, then Alex's receipt.
  ids.email = await create({
    inputType: "email",
    input: "Party on Saturday",
    startedByMemberId: null,
    proposals: stored(),
  });
  ids.letter = await create({
    inputType: "text",
    input: "The school letter",
    startedByMemberId: ids.sam,
    proposals: stored(),
  });
  ids.receipt = await create({
    inputType: "pdf",
    input: "CORNER SHOP receipt total 12.34",
    startedByMemberId: ids.alex,
    proposals: stored([LINE]),
  });
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * The imports a principal's list shows.
 *
 * @param principal - Who asks.
 * @returns Their ids, newest first.
 */
async function listed(principal: Principal): Promise<string[]> {
  return (await listAiImports(db, principal)).imports.map((row) => row.id);
}

describe("a receipt import", () => {
  it("is listed and read, spending and all, by its importer", async () => {
    expect(await listed(alex)).toEqual([ids.receipt, ids.letter, ids.email]);
    const own = await getAiImport(db, alex, ids.receipt);
    expect(own.proposals?.spending).toHaveLength(1);
    expect(own.preview).toContain("CORNER SHOP");
  });

  it("is left out of every other adult's, admin's, and elevated display's list, and read as not there", async () => {
    for (const principal of [sam, jo, elevated]) {
      expect(await listed(principal)).toEqual([ids.letter, ids.email]);
      await expect(getAiImport(db, principal, ids.receipt)).rejects.toBeInstanceOf(NotFoundError);
    }
    // A display without a PIN reads no imports at all, as before.
    await expect(listAiImports(db, display)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("can't be applied by anyone but its importer, its spending or the rest of it", async () => {
    for (const principal of [sam, jo]) {
      await expect(applyAiImport(db, principal, ids.receipt, SPENDING)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(applyAiImport(db, principal, ids.receipt, NOTHING)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    }
    // A display never keeps a budget (the budget's own refusal), nor sees the import at all.
    await expect(applyAiImport(db, elevated, ids.receipt, SPENDING)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(applyAiImport(db, elevated, ids.receipt, NOTHING)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect((await db.aiImport.findUniqueOrThrow({ where: { id: ids.receipt } })).status).toBe(
      "ready",
    );
    expect(await db.budgetEntry.count()).toBe(0);
  });

  it("can't lend its spending to someone applying another import", async () => {
    await expect(applyAiImport(db, sam, ids.email, SPENDING)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("every other import", () => {
  it("is still every adult's and admin's to read and apply, as forwarded emails always were", async () => {
    expect((await getAiImport(db, jo, ids.letter)).preview).toBe("The school letter");
    expect((await getAiImport(db, alex, ids.email)).preview).toBe("Party on Saturday");
    expect((await applyAiImport(db, alex, ids.letter, NOTHING)).import.status).toBe("applied");
  });

  // The receipts left out are filtered after the page is read, so a full page of them mustn't hide what's behind it.
  it("still shows past a full page of someone else's receipts", async () => {
    await db.aiImport.createMany({
      data: Array.from({ length: 60 }, (_, n) => ({
        inputType: "pdf" as const,
        input: `receipt ${String(n)}`,
        status: "ready" as const,
        startedByMemberId: ids.alex,
        proposals: stored([LINE]),
        createdAt: new Date(Date.UTC(2031, 0, 1, 0, n)),
      })),
    });
    const shown = await listed(sam);
    expect(shown).toContain(ids.letter);
    expect(shown).toContain(ids.email);
    expect(shown).not.toContain(ids.receipt);
  });
});
