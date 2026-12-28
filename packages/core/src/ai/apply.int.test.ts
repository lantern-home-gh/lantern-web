// apply.int.test.ts: applying an AI import after review, against a real Postgres: only what was chosen, as edited,
// written through the app's writers, permissions before any write, and a retry that writes only what's missing.

import {
  aiApplyBodySchema,
  proposalsSchema,
  Temporal,
  type AiApplyBody,
  type Proposals,
} from "@app/shared";
import { mkdir, mkdtemp, readdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openReceipt, sweepReceipts } from "../budget/receipts";
import { getDb } from "../db";
import { ConflictError, ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import { applyAiImport, proposalId } from "./apply";

const db = getDb();
let adult: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };
const ids = { maya: "", grocery: "", lunch: "" };

/**
 * What the model proposed: a trip, a weekly class, a three-day camp, two things to buy, and a lunch.
 *
 * @returns The proposals, matched to the household.
 */
function proposals(): Proposals {
  const day = (text: string) => Temporal.PlainDate.from(text);
  const event = {
    endDate: null,
    endTime: null,
    rrule: null,
    location: null,
    notes: null,
    memberIds: [] as string[],
  };
  return {
    events: [
      {
        ...event,
        title: "Museum trip",
        date: day("2026-11-12"),
        startTime: "09:00",
        endTime: "15:30",
        memberIds: [ids.maya],
      },
      {
        ...event,
        title: "Swimming",
        date: day("2026-11-03"),
        startTime: "16:00",
        rrule: "FREQ=WEEKLY;BYDAY=TU",
      },
      {
        ...event,
        title: "Football camp",
        date: day("2026-12-21"),
        startTime: null,
        endDate: day("2026-12-23"),
      },
    ],
    listItems: [
      { text: "Paper plates", listId: ids.grocery },
      { text: "Napkins", listId: null },
    ],
    meals: [{ date: day("2026-11-12"), slotId: ids.lunch, text: "Sandwiches" }],
    spending: [],
  };
}

/**
 * A ready import holding the proposals.
 *
 * @returns Its id.
 */
async function readyImport(): Promise<string> {
  const row = await db.aiImport.create({
    data: {
      inputType: "text",
      input: "The newsletter",
      status: "ready",
      proposals: proposalsSchema.encode(proposals()),
    },
  });
  return row.id;
}

/**
 * Everything chosen, as proposed, with each proposal's index; Napkins gets the Grocery list the reviewer chose.
 *
 * @returns The body.
 */
function everything(): AiApplyBody {
  const { events, listItems, meals } = proposals();
  return {
    events: events.map((event, index) => ({ ...event, index })),
    listItems: listItems.map((item, index) => ({ ...item, index, listId: ids.grocery })),
    meals: meals.map((meal, index) => ({ ...meal, index, slotId: ids.lunch })),
    spending: [],
  };
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  await db.calendar.create({ data: { name: "Family", color: "slate" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  ids.maya = (await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } })).id;
  ids.grocery = (
    await db.list.create({
      data: { name: "Grocery", color: "mint", icon: "🛒", type: "grocery", sortOrder: 0 },
    })
  ).id;
  ids.lunch = (
    await db.mealSlot.create({ data: { kind: "lunch", color: "sky", sortOrder: 1 } })
  ).id;
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  child = { kind: "user", userId: "user-maya", memberId: ids.maya, role: "child" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("proposalId", () => {
  it("AI-4: is the same UUID for the same import, kind, and index, and differs otherwise", () => {
    const importId = "0190f3a0-0000-7000-8000-000000000001";
    const id = proposalId(importId, "event", 0);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(proposalId(importId, "event", 0)).toBe(id);
    expect(proposalId(importId, "event", 1)).not.toBe(id);
    expect(proposalId(importId, "meal", 0)).not.toBe(id);
  });
});

describe("applyAiImport", () => {
  it("AI-4: writes only the chosen proposals, as edited, through the app's writers", async () => {
    const id = await readyImport();
    const body = everything();
    // The reviewer renamed the trip, dropped swimming and the plates.
    body.events = body.events
      .filter((event) => event.title !== "Swimming")
      .map((event) => (event.index === 0 ? { ...event, title: "Year 4 museum trip" } : event));
    body.listItems = body.listItems.filter((item) => item.text === "Napkins");
    const result = await applyAiImport(db, adult, id, body);
    expect(result.created).toEqual({ events: 2, listItems: 1, meals: 1, spending: 0 });
    expect(result.import.status).toBe("applied");

    const trip = await db.event.findUniqueOrThrow({
      where: { id: proposalId(id, "event", 0) },
      include: { members: true },
    });
    expect(trip).toMatchObject({ title: "Year 4 museum trip", allDay: false, source: "local" });
    // 09:00 to 15:30 in London, on GMT in November.
    expect(trip.startAt?.toISOString()).toBe("2026-11-12T09:00:00.000Z");
    expect(trip.endAt?.toISOString()).toBe("2026-11-12T15:30:00.000Z");
    expect(trip.members.map((member) => member.memberId)).toEqual([ids.maya]);
    // Three days all day: the end date is the day after the last.
    const camp = await db.event.findUniqueOrThrow({ where: { id: proposalId(id, "event", 2) } });
    expect(camp).toMatchObject({ allDay: true });
    expect(camp.endDate?.toISOString().slice(0, 10)).toBe("2026-12-24");
    expect(await db.event.count({ where: { title: "Swimming" } })).toBe(0);
    expect(
      await db.listItem.findMany({ where: { listId: ids.grocery }, select: { text: true } }),
    ).toEqual([{ text: "Napkins" }]);
    expect(await db.mealEntry.count({ where: { id: proposalId(id, "meal", 0) } })).toBe(1);
    await expect(applyAiImport(db, adult, id, body)).rejects.toMatchObject({
      code: "already_applied",
    });
  });

  // An apply that fails part way and is retried must not write the first part twice.
  it("AI-4: a retry after a failure part way writes only what's missing", async () => {
    const id = await readyImport();
    const body = everything();
    const broken = {
      ...body,
      meals: body.meals.map((meal) => ({
        ...meal,
        slotId: "0190f3a0-0000-7000-8000-0000000000ff",
      })),
    };
    await expect(applyAiImport(db, adult, id, broken)).rejects.toMatchObject({
      code: "unknown_slot",
    });
    expect((await db.aiImport.findUniqueOrThrow({ where: { id } })).status).toBe("ready");
    expect(await db.event.count({ where: { id: proposalId(id, "event", 0) } })).toBe(1);
    await applyAiImport(db, adult, id, body);
    expect(
      await db.event.count({
        where: { id: { in: [0, 1, 2].map((index) => proposalId(id, "event", index)) } },
      }),
    ).toBe(3);
    expect(await db.listItem.count({ where: { id: proposalId(id, "list_item", 0) } })).toBe(1);
  });

  // Only an event's writer was forgiven for an id it had: a list item an earlier attempt wrote, moved to another list
  // since, answered 409 to every retry (#1365).
  it("AI-4: a retry goes on past an item an earlier attempt wrote and someone moved since", async () => {
    const id = await readyImport();
    const body = everything();
    const broken = {
      ...body,
      meals: body.meals.map((meal) => ({
        ...meal,
        slotId: "0190f3a0-0000-7000-8000-0000000000ff",
      })),
    };
    await expect(applyAiImport(db, adult, id, broken)).rejects.toMatchObject({
      code: "unknown_slot",
    });
    const hardware = await db.list.create({
      data: { name: "Hardware", color: "slate", icon: "🔧", type: "generic", sortOrder: 1 },
    });
    await db.listItem.update({
      where: { id: proposalId(id, "list_item", 0) },
      data: { listId: hardware.id },
    });
    await applyAiImport(db, adult, id, body);
    expect(await db.mealEntry.count({ where: { id: proposalId(id, "meal", 0) } })).toBe(1);
    expect((await db.aiImport.findUniqueOrThrow({ where: { id } })).status).toBe("applied");
  });

  // A title of spaces, or a meal longer than a meal entry takes, threw inside the loop after earlier proposals were
  // written, and answered a bare 500 (#1365).
  it("AI-4: refuses a proposal its writer won't take, naming it, before writing anything", async () => {
    const id = await readyImport();
    const body = everything();
    const blank = {
      ...body,
      events: body.events.map((event, index) => (index === 1 ? { ...event, title: "   " } : event)),
    };
    await expect(applyAiImport(db, adult, id, blank)).rejects.toMatchObject({
      code: "invalid_proposal",
    });
    const long = { ...body, meals: body.meals.map((meal) => ({ ...meal, text: "x".repeat(150) })) };
    await expect(applyAiImport(db, adult, id, long)).rejects.toMatchObject({
      code: "invalid_proposal",
    });
    expect(await db.event.count({ where: { id: proposalId(id, "event", 0) } })).toBe(0);
    // The route's body refuses it too, as the review's field stops at the limit.
    expect(
      aiApplyBodySchema.shape.meals.element.shape.text.safeParse("x".repeat(150)).success,
    ).toBe(false);
  });

  it("AI-4: refuses a child before writing anything, and an import not ready", async () => {
    const id = await readyImport();
    const before = await db.event.count();
    await expect(applyAiImport(db, child, id, everything())).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.event.count()).toBe(before);
    const queued = await db.aiImport.create({ data: { inputType: "text", input: "Later" } });
    await expect(applyAiImport(db, adult, queued.id, everything())).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(applyAiImport(db, adult, queued.id, everything())).rejects.toMatchObject({
      code: "not_ready",
    });
  });
});

describe("BUD-8: applying a receipt's spending", () => {
  it("adds a receipt transaction in the applier's budget with the import's file kept on it, once", async () => {
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
    const groceries = (
      await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } })
    ).id;
    const env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-receipts-")) };
    const row = await db.aiImport.create({
      data: {
        inputType: "pdf",
        input: "",
        status: "ready",
        startedByMemberId: adult.kind === "user" ? adult.memberId : null,
        proposals: proposalsSchema.encode({
          events: [],
          listItems: [],
          meals: [],
          spending: [
            {
              payee: "Warehouse club",
              date: Temporal.PlainDate.from("2026-11-01"),
              amount: 6_794,
              categoryId: groceries,
              parts: [],
            },
          ],
        }),
      },
    });
    // The file the run kept for the receipt, named after its import.
    await mkdir(path.join(env.APP_DATA_DIR, "imports"), { recursive: true });
    await writeFile(path.join(env.APP_DATA_DIR, "imports", `${row.id}.pdf`), "%PDF-1.7 receipt");
    const body: AiApplyBody = {
      events: [],
      listItems: [],
      meals: [],
      spending: [
        {
          index: 0,
          payee: "Warehouse club",
          date: Temporal.PlainDate.from("2026-11-01"),
          amount: 6_794,
          categoryId: groceries,
        },
      ],
    };
    // A child can't keep a budget, so can't apply spending, and nothing is written.
    await expect(applyAiImport(db, child, row.id, body, env)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const result = await applyAiImport(db, adult, row.id, body, env);
    expect(result.created.spending).toBe(1);
    const entry = await db.budgetEntry.findUniqueOrThrow({
      where: { id: proposalId(row.id, "spending", 0) },
      include: { shares: true },
    });
    expect(entry).toMatchObject({ source: "receipt", amount: 6_794n, payee: "Warehouse club" });
    expect(entry.shares.map((share) => share.amount)).toEqual([6_794n]);
    expect(entry.receiptFile).toBe(`${entry.id}.pdf`);
    expect(await readdir(path.join(env.APP_DATA_DIR, "receipts"))).toEqual([`${entry.id}.pdf`]);
    // The import's own copy is gone, and a second apply is refused.
    expect(await readdir(path.join(env.APP_DATA_DIR, "imports"))).toEqual([]);
    await expect(applyAiImport(db, adult, row.id, body, env)).rejects.toBeInstanceOf(ConflictError);
  });

  // #1828: a receipt split across categories is one transaction with a part per category (until then, #1774 made a
  // transaction per part), showing the receipt, which the sweep keeps while the transaction is there.
  it("BUD-9: adds one transaction with a part per category, showing the receipt, and once", async () => {
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
    const [food, home] = await Promise.all(
      ["Food", "Home"].map(
        async (name) => (await db.budgetCategory.create({ data: { kind: "expense", name } })).id,
      ),
    );
    const env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-receipt-parts-")) };
    const row = await db.aiImport.create({
      data: {
        inputType: "pdf",
        input: "",
        status: "ready",
        startedByMemberId: adult.kind === "user" ? adult.memberId : null,
        proposals: proposalsSchema.encode({
          events: [],
          listItems: [],
          meals: [],
          spending: [
            {
              payee: "Warehouse club",
              date: Temporal.PlainDate.from("2026-11-01"),
              amount: 6_794,
              categoryId: food ?? null,
              parts: [
                { categoryId: food ?? null, amount: 4_484 },
                { categoryId: home ?? null, amount: 2_310 },
              ],
            },
          ],
        }),
      },
    });
    await mkdir(path.join(env.APP_DATA_DIR, "imports"), { recursive: true });
    await writeFile(path.join(env.APP_DATA_DIR, "imports", `${row.id}.pdf`), "%PDF-1.7 receipt");
    const body = aiApplyBodySchema.parse({
      events: [],
      listItems: [],
      meals: [],
      spending: [
        {
          index: 0,
          payee: "Warehouse club",
          date: "2026-11-01",
          amount: 6_794,
          parts: [
            { categoryId: food, amount: 4_484 },
            { categoryId: home, amount: 2_310 },
          ],
        },
      ],
    });
    // Parts that don't add up to the total aren't a body.
    expect(
      aiApplyBodySchema.safeParse({
        ...body,
        spending: [{ ...body.spending[0], parts: [{ categoryId: food, amount: 4_484 }] }],
      }).success,
    ).toBe(false);

    const result = await applyAiImport(db, adult, row.id, body, env);
    expect(result.created.spending).toBe(1);
    // The transaction keeps the id a receipt in one category always had, so a retry across the change finds it.
    const id = proposalId(row.id, "spending", 0);
    expect(proposalId(row.id, "spending", 0, 0)).toBe(id);
    const entry = await db.budgetEntry.findUniqueOrThrow({
      where: { id },
      include: { parts: { orderBy: { position: "asc" }, include: { shares: true } } },
    });
    expect(entry.amount).toBe(6_794n);
    expect(
      entry.parts.map((part) => [part.categoryId, part.amount, part.shares[0]?.amount]),
    ).toEqual([
      [food, 4_484n, 4_484n],
      [home, 2_310n, 2_310n],
    ]);
    const shared = `${id}.pdf`;
    expect(entry.receiptFile).toBe(shared);
    expect(await readdir(path.join(env.APP_DATA_DIR, "receipts"))).toEqual([shared]);
    expect(new TextDecoder().decode((await openReceipt(db, adult, id, env)).bytes)).toBe(
      "%PDF-1.7 receipt",
    );

    // A run cut off before it marked the import applied is tried again: it adds nothing twice.
    await db.aiImport.update({ where: { id: row.id }, data: { status: "ready" } });
    await writeFile(path.join(env.APP_DATA_DIR, "imports", `${row.id}.pdf`), "%PDF-1.7 receipt");
    await applyAiImport(db, adult, row.id, body, env);
    expect(await db.budgetEntryPart.count({ where: { entryId: id } })).toBe(2);
    expect(await db.budgetEntry.count({ where: { receiptFile: shared } })).toBe(1);

    // With the transaction purged, the sweep takes the file.
    const old = new Date(Date.now() - 48 * 3600 * 1000);
    await utimes(path.join(env.APP_DATA_DIR, "receipts", shared), old, old);
    await db.budgetEntry.delete({ where: { id } });
    expect(await sweepReceipts(db, Temporal.Now.instant(), env)).toBe(1);
  });
});
