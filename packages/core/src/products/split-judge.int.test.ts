// split-judge.int.test.ts: the AI's look at names that may be several things, against a real Postgres with the
// provider answered by a fake fetch.

// Only the names and their parts are sent, never a category or a name an adult kept whole; a sure name is split or
// kept as the AI's, an unsure one stays open and isn't asked about again, and a provider failing over the names still
// lets the duplicates' rules run.

import { productKey } from "@app/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { UnavailableError } from "../errors";
import { checkForDuplicates } from "./duplicate-checks";
import { judgeSplitNames } from "./split-judge";

const db = getDb();
/** The bodies the fake provider was sent, and what it answers in turn; null answers 500, as a failing one does. */
const asked: { messages: { role: string; content: unknown }[] }[] = [];
let answers: (string | null)[] = [];

const fakeFetch: typeof fetch = (_input, init) => {
  asked.push(
    JSON.parse(typeof init?.body === "string" ? init.body : "{}") as (typeof asked)[number],
  );
  const content = answers[Math.min(asked.length, answers.length) - 1];
  return Promise.resolve(
    content === null
      ? new Response("down", { status: 500 })
      : Response.json({ choices: [{ message: { content: content ?? "" } }] }),
  );
};

/**
 * The provider's answer giving each numbered name its verdict.
 *
 * @param verdicts - The verdicts, the first name's first.
 * @returns The answer.
 */
const answer = (...verdicts: string[]): string =>
  JSON.stringify({ verdicts: verdicts.map((verdict, index) => ({ name: index + 1, verdict })) });

/**
 * What the provider's last request sent beside the instructions, as one string.
 *
 * @returns The user message's content.
 */
const lastNames = (): string =>
  JSON.stringify(
    asked
      .at(-1)
      ?.messages.filter((message) => message.role === "user")
      .map((message) => message.content) ?? [],
  );

/**
 * Makes a product with its name's key, in the pantry, and, when given parts, lists it under Possibly two things as the
 * rules would.
 *
 * @param name - Its name.
 * @param parts - The parts the rules propose, if any.
 * @param status - The name's state, open by default.
 * @returns Its id.
 */
async function product(
  name: string,
  parts?: string[],
  status: "open" | "kept" = "open",
): Promise<string> {
  const { id } = await db.product.create({
    data: { name, category: "pantry", keys: { create: { key: productKey(name) } } },
  });
  if (parts !== undefined) {
    await db.productSplit.create({
      data: { key: productKey(name), productId: id, parts, joiner: "and", status, judge: "rules" },
    });
  }
  return id;
}

/**
 * A name's row.
 *
 * @param name - The name.
 * @returns Its status and judge.
 */
async function verdictOf(name: string): Promise<{ status: string; judge: string }> {
  const row = await db.productSplit.findUniqueOrThrow({ where: { key: productKey(name) } });
  return { status: row.status, judge: row.judge };
}

beforeEach(async () => {
  asked.length = 0;
  answers = [];
  await db.productSplit.deleteMany();
  await db.productPair.deleteMany();
  await db.listItem.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.duplicateCheck.deleteMany();
  await db.auditLog.deleteMany();
  await db.aiProvider.upsert({
    where: { singleton: true },
    create: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    update: {},
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("judgeSplitNames", () => {
  it("AI-7: with AI off, sends nothing", async () => {
    await db.aiProvider.deleteMany();
    await product("chicken and dumpling", ["chicken", "dumpling"]);
    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      split: 0,
      kept: 0,
    });
    expect(asked).toHaveLength(0);
  });

  it("AI-7: sends only the names and parts, splits a sure one as the AI's, and keeps a sure one whole", async () => {
    await product("chicken and dumpling", ["chicken", "dumpling"]);
    const rice = await product("rice and peas", ["rice", "peas"]);
    await product("fish and chips", ["fish", "chips"], "kept");
    answers = [answer("one", "several")];

    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toEqual({
      judged: 2,
      split: 1,
      kept: 1,
    });
    expect(asked).toHaveLength(1);
    expect(lastNames()).toContain("1. chicken and dumpling → chicken | dumpling");
    expect(lastNames()).toContain("2. rice and peas → rice | peas");
    // Never a category, and never a name an adult kept whole.
    expect(lastNames()).not.toContain("pantry");
    expect(lastNames()).not.toContain("fish");

    expect(await verdictOf("chicken and dumpling")).toEqual({ status: "kept", judge: "ai" });
    expect(await verdictOf("rice and peas")).toEqual({ status: "split", judge: "ai" });
    expect((await db.product.findUniqueOrThrow({ where: { id: rice } })).deletedAt).not.toBeNull();
    const live = await db.product.findMany({ where: { deletedAt: null }, select: { name: true } });
    expect(live.map((row) => row.name).sort()).toEqual([
      "chicken and dumpling",
      "fish and chips",
      "peas",
      "rice",
    ]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "product.split" } });
    expect(audit).toMatchObject({ actor: "ai", actorId: null, entityId: rice });
  });

  // A name the model can't settle waits for an adult; asking again every 15 minutes would only cost tokens.
  it("AI-7: leaves an unsure name open, and doesn't ask about it again", async () => {
    await product("chicken and dumpling", ["chicken", "dumpling"]);
    answers = [answer("unsure")];
    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toEqual({
      judged: 1,
      split: 0,
      kept: 0,
    });
    expect(await verdictOf("chicken and dumpling")).toEqual({ status: "open", judge: "ai" });

    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toMatchObject({ judged: 0 });
    expect(asked).toHaveLength(1);
  });

  it("AI-7: asks again next time about a name the answer left out", async () => {
    await product("chicken and dumpling", ["chicken", "dumpling"]);
    await product("rice and peas", ["rice", "peas"]);
    answers = [answer("unsure"), answer("several")];
    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toMatchObject({ judged: 2 });
    expect(await verdictOf("rice and peas")).toEqual({ status: "open", judge: "rules" });

    expect(await judgeSplitNames(db, { fetch: fakeFetch })).toEqual({
      judged: 1,
      split: 1,
      kept: 0,
    });
    expect(lastNames()).toContain("1. rice and peas → rice | peas");
  });

  it("AI-7: looks only at the products given", async () => {
    await product("chicken and dumpling", ["chicken", "dumpling"]);
    const rice = await product("rice and peas", ["rice", "peas"]);
    answers = [answer("unsure")];
    expect(await judgeSplitNames(db, { fetch: fakeFetch, onlyWith: [rice] })).toMatchObject({
      judged: 1,
    });
    expect(lastNames()).not.toContain("chicken");
  });
});

describe("checkForDuplicates", () => {
  // The rules run with or without AI, so a provider that's down mustn't stop them.
  it("AI-7: runs the duplicates' rules when the provider fails over the names, and keeps its code", async () => {
    await product("chicken and dumpling");
    await product("courgette");
    await product("zucchini");
    answers = [null];
    await expect(checkForDuplicates(db, { fetch: fakeFetch, full: true })).rejects.toBeInstanceOf(
      UnavailableError,
    );
    // The rules listed the name, and merged the regional spellings.
    expect(await verdictOf("chicken and dumpling")).toEqual({ status: "open", judge: "rules" });
    expect(
      await db.product.count({
        where: { deletedAt: null, name: { in: ["courgette", "zucchini"] } },
      }),
    ).toBe(1);
    expect(
      (await db.duplicateCheck.findUniqueOrThrow({ where: { singleton: true } })).errorCode,
    ).not.toBeNull();
  });
});
