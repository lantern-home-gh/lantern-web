// imports.int.test.ts: AI imports against a real Postgres: starting one queues it, the worker's run reads it into
// proposals or records why it couldn't, and None refuses to start one.

// The provider is answered by a fake fetch with a recorded answer (fixtures/README.md).

import { readFileSync } from "node:fs";
import { Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ConflictError, ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import {
  getAiImport,
  listAiImports,
  runAiImport,
  startAiImport,
  type RunAiImportJob,
} from "./imports";

const db = getDb();
const NEWSLETTER = readFileSync(new URL("fixtures/newsletter.txt", import.meta.url), "utf8");
const ANSWER = readFileSync(new URL("fixtures/openai-newsletter.json", import.meta.url), "utf8");

let adult: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };
const ids = { maya: "", leo: "", grocery: "", lunch: "" };
/** The jobs handed to the worker, and how the fake provider answers. */
const queued: RunAiImportJob[] = [];
let status = 200;
let asked = 0;
/** What the fake provider answers with, and the bodies it was sent. */
let answer = ANSWER;
const sent: string[] = [];

const fakeFetch: typeof fetch = (_input, init) => {
  asked += 1;
  sent.push(typeof init?.body === "string" ? init.body : "");
  return Promise.resolve(
    new Response(status === 200 ? answer : "{}", {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
};
const deps = {
  fetch: fakeFetch,
  queue: (job: RunAiImportJob) => {
    queued.push(job);
    return Promise.resolve();
  },
};

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  ids.maya = (await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } })).id;
  ids.leo = (await db.member.create({ data: { name: "Leo", color: "sky", role: "child" } })).id;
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

beforeEach(async () => {
  await db.aiImport.deleteMany();
  // An Ollama on the LAN, which needs no key.
  await db.aiProvider.upsert({
    where: { singleton: true },
    create: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    update: {},
  });
  queued.length = 0;
  status = 200;
  asked = 0;
  answer = ANSWER;
  sent.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("startAiImport", () => {
  it("AI-2: is for adults and admins, and refuses with AI off, saving nothing", async () => {
    await expect(startAiImport(db, child, NEWSLETTER, deps)).rejects.toBeInstanceOf(ForbiddenError);
    await db.aiProvider.deleteMany();
    await expect(startAiImport(db, adult, NEWSLETTER, deps)).rejects.toBeInstanceOf(ConflictError);
    expect(await db.aiImport.count()).toBe(0);
    expect(queued).toEqual([]);
    expect(asked).toBe(0);
  });

  it("AI-2: saves the text queued and hands it to the worker, asking the provider nothing yet", async () => {
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    expect(started).toMatchObject({
      inputType: "text",
      status: "queued",
      proposals: null,
      errorCode: null,
      preview: NEWSLETTER.slice(0, 200),
    });
    expect(queued).toEqual([{ importId: started.id }]);
    expect(asked).toBe(0);
  });
});

describe("runAiImport", () => {
  it("AI-3: reads the import into proposals matched to the household, once", async () => {
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    expect(await runAiImport(db, started.id, deps)).toBe("ready");
    const ready = await getAiImport(db, adult, started.id);
    expect(ready.status).toBe("ready");
    expect(ready.proposals?.events.map((event) => event.memberIds)).toEqual([
      [ids.maya],
      [ids.leo],
      [],
    ]);
    expect(ready.proposals?.events[0]?.date).toEqual(Temporal.PlainDate.from("2026-11-12"));
    expect(ready.proposals?.listItems).toEqual([
      { text: "Paper plates", listId: ids.grocery },
      { text: "Napkins", listId: null },
    ]);
    expect(ready.proposals?.meals).toEqual([
      { date: Temporal.PlainDate.from("2026-11-12"), slotId: ids.lunch, text: "Sandwiches" },
    ]);
    // A job delivered twice runs once.
    expect(await runAiImport(db, started.id, deps)).toBeNull();
    expect(asked).toBe(1);
  });

  // Text imports once sent the model an empty string, so every pasted or forwarded import read nothing (#1338).
  it("AI-2: sends the model the pasted text", async () => {
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    expect(await runAiImport(db, started.id, deps)).toBe("ready");
    expect(sent[0]).toContain("Natural History Museum");
    expect(sent[0]).toContain("Oak Lane Primary");
  });

  // A rule past the wire's 500 characters threw on encoding and left the import running for good (#1338).
  it("AI-3: fails an answer whose repeat rule is too long, rather than leaving it running", async () => {
    const recorded = JSON.parse(ANSWER) as { choices: { message: { content: string } }[] };
    const first = recorded.choices[0];
    if (first === undefined) throw new Error("The fixture has no answer.");
    first.message.content = first.message.content.replace(
      '"repeat": null',
      `"repeat": "FREQ=WEEKLY;BYDAY=${"MO,".repeat(200)}TU"`,
    );
    answer = JSON.stringify(recorded);
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    expect(await runAiImport(db, started.id, deps)).toBe("failed");
    expect(await getAiImport(db, adult, started.id)).toMatchObject({
      status: "failed",
      errorCode: "ai_bad_response",
    });
    // Asked once more, naming the problem, before giving up.
    expect(asked).toBe(2);
    expect(sent[1]).toContain("longer than 500 characters");
  });

  it("AI-2: records the provider's failure without throwing, so the job isn't retried", async () => {
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    status = 401;
    expect(await runAiImport(db, started.id, deps)).toBe("failed");
    expect(await getAiImport(db, adult, started.id)).toMatchObject({
      status: "failed",
      errorCode: "ai_unauthorized",
      proposals: null,
    });
  });

  it("AI-1: fails an import queued before AI was turned off, without asking anyone", async () => {
    const started = await startAiImport(db, adult, NEWSLETTER, deps);
    await db.aiProvider.deleteMany();
    expect(await runAiImport(db, started.id, deps)).toBe("failed");
    expect((await getAiImport(db, adult, started.id)).errorCode).toBe("ai_off");
    expect(asked).toBe(0);
  });
});

describe("listAiImports", () => {
  it("AI-4: lists the imports newest first, for adults and admins", async () => {
    const first = await startAiImport(db, adult, "Piano on Mondays", deps);
    const second = await startAiImport(db, adult, "Football on Saturdays", deps);
    const { imports } = await listAiImports(db, adult);
    expect(imports.map((item) => item.id)).toEqual([second.id, first.id]);
    await expect(listAiImports(db, child)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("BUD-8: spending from a receipt", () => {
  const RECEIPT = readFileSync(new URL("fixtures/receipt.txt", import.meta.url), "utf8");

  it("tells the model an adult's spending categories while the budget is on, and keeps the spending, but not while it's off", async () => {
    await db.household.updateMany({ data: { settings: { budget: true, budgetCurrency: "USD" } } });
    await db.budgetCategory.create({ data: { kind: "expense", name: "Groceries" } });
    answer = readFileSync(new URL("fixtures/openai-receipt.json", import.meta.url), "utf8");
    const on = await startAiImport(db, adult, RECEIPT, deps);
    expect(await runAiImport(db, on.id, deps)).toBe("ready");
    expect(sent.at(-1)).toContain("Its category is one of: Groceries.");
    expect((await getAiImport(db, adult, on.id)).proposals?.spending).toMatchObject([
      { payee: "SPRINGFIELD #482", amount: 6_794 },
    ]);
    // Off, the model is told to leave spending empty, and what it gives anyway is dropped.
    await db.household.updateMany({ data: { settings: { budget: false } } });
    const off = await startAiImport(db, adult, RECEIPT, deps);
    expect(await runAiImport(db, off.id, deps)).toBe("ready");
    expect(sent.at(-1)).toContain('Leave \\"spending\\" empty.');
    expect((await getAiImport(db, adult, off.id)).proposals?.spending).toEqual([]);
  });
});
