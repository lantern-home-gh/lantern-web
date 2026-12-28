// duplicates.int.test.ts: the duplicate finder against a real Postgres, the provider answered by a fake fetch: the
// rules merge and flag with AI off and send nothing, and the AI's verdicts refine them, each acted on and kept.

// A sure pair merges into the product used more, as Lantern's from the rules and the AI's from the AI; a close one
// stays open; the AI can take a rules flag off the list; a judged pair isn't asked again until a rename, and a
// kept-apart one never is.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { findDuplicateProducts } from "./duplicates";

const db = getDb();
/** The bodies the fake provider was sent, and what it answers in turn. */
const asked: { messages: { role: string; content: unknown }[] }[] = [];
let answers: string[] = [];

const fakeFetch: typeof fetch = (_input, init) => {
  asked.push(
    JSON.parse(typeof init?.body === "string" ? init.body : "{}") as (typeof asked)[number],
  );
  const content = answers[asked.length - 1] ?? answers.at(-1) ?? "";
  return Promise.resolve(Response.json({ choices: [{ message: { content } }] }));
};

/**
 * The messages of the provider's last request, as one string.
 *
 * @returns The messages' content.
 */
const lastPairs = (): string =>
  JSON.stringify(asked.at(-1)?.messages.map((message) => message.content) ?? []);

let list = "";

/**
 * Makes a product with its key, and as many grocery items for it as asked.
 *
 * @param name - Its name.
 * @param items - How many items name it.
 * @returns Its id.
 */
async function product(name: string, items = 0): Promise<string> {
  const { id } = await db.product.create({
    data: { name, category: "pantry", keys: { create: { key: name.toLowerCase() } } },
  });
  for (let index = 0; index < items; index += 1) {
    await db.listItem.create({
      data: { listId: list, text: name, productId: id, sortOrder: index },
    });
  }
  return id;
}

beforeEach(async () => {
  asked.length = 0;
  answers = [];
  await db.productPair.deleteMany();
  await db.listItem.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.list.deleteMany();
  await db.auditLog.deleteMany();
  list = (
    await db.list.create({
      data: { name: "Grocery", color: "mint", icon: "cart", type: "grocery", sortOrder: 0 },
    })
  ).id;
  await db.aiProvider.upsert({
    where: { singleton: true },
    create: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    update: {},
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("findDuplicateProducts", () => {
  it("LST-11: with AI off, asks nothing, and the rules leave names in another order alone", async () => {
    await db.aiProvider.deleteMany();
    await product("Crushed tomatoes");
    await product("Tomatoes, crushed");
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 0,
      flagged: 0,
    });
    expect(asked).toEqual([]);
    expect(await db.productPair.count()).toBe(0);
  });

  it("AI-7: merges a sure pair into the product used more, as the AI's, and sends only names and categories", async () => {
    const less = await product("Tomatoes, crushed", 1);
    const more = await product("Crushed tomatoes", 2);
    await product("Bread", 1);
    answers = [JSON.stringify({ verdicts: [{ pair: 1, verdict: "same" }] })];

    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toMatchObject({ merged: 1 });

    const sent = lastPairs();
    expect(sent).toContain("Crushed tomatoes (pantry)");
    expect(sent).toContain("Tomatoes, crushed (pantry)");
    expect(sent).not.toContain("Bread");
    const kept = await db.product.findUniqueOrThrow({ where: { id: more } });
    const gone = await db.product.findUniqueOrThrow({ where: { id: less } });
    expect(kept.deletedAt).toBeNull();
    expect(gone.deletedAt).not.toBeNull();
    expect(await db.listItem.count({ where: { productId: more } })).toBe(3);
    // The merged name finds the kept product from now on.
    expect(
      (await db.productKey.findUnique({ where: { key: "tomatoes, crushed" } }))?.productId,
    ).toBe(more);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "product.merge" } });
    expect(audit).toMatchObject({ actor: "ai", actorId: null, entityId: more });
    expect(await db.productPair.findFirstOrThrow()).toMatchObject({
      verdict: "same",
      status: "merged",
    });
  });

  // The rules flag parmesan and parmesan cheese; the AI agrees, and the pair counts once.
  it("AI-7: keeps a close pair open, and doesn't ask about a judged pair again until one is renamed", async () => {
    const parmesan = await product("Parmesan");
    await product("Parmesan cheese");
    answers = [JSON.stringify({ verdicts: [{ pair: 1, verdict: "close" }] })];
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toMatchObject({ flagged: 1 });
    expect(await db.productPair.findFirstOrThrow()).toMatchObject({
      verdict: "close",
      status: "open",
      judge: "ai",
    });
    expect(await db.product.count({ where: { deletedAt: null } })).toBe(2);

    // A second sweep asks nothing: the pair was judged for these names.
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toMatchObject({ judged: 0 });
    expect(asked).toHaveLength(1);

    await db.product.update({ where: { id: parmesan }, data: { name: "Grated parmesan cheese" } });
    answers = [JSON.stringify({ verdicts: [{ pair: 1, verdict: "different" }] })];
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toMatchObject({ judged: 1 });
    expect(await db.productPair.findFirstOrThrow()).toMatchObject({
      verdict: "different",
      status: "done",
    });
  });

  it("AI-7: never asks about, or merges, a pair an adult kept apart", async () => {
    const [a, b] = [await product("Spring onions"), await product("Spring onion")];
    const [productId, otherId] = a < b ? [a, b] : [b, a];
    await db.productPair.create({
      data: {
        productId,
        otherId,
        productName: "old",
        otherName: "names",
        verdict: "close",
        status: "not_same",
      },
    });
    answers = [JSON.stringify({ verdicts: [{ pair: 1, verdict: "same" }] })];
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 0,
      flagged: 0,
    });
    expect(asked).toEqual([]);
  });

  // AI-3's rule, which AI-7 shares: an answer out of shape is asked for again once.
  it("asks again once when the answer is out of shape", async () => {
    // A pair the rules pass over ("heavy" changes the thing), so only the AI judges it.
    await product("Cream");
    await product("Heavy cream");
    answers = ["not json", JSON.stringify({ verdicts: [{ pair: 1, verdict: "close" }] })];
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toMatchObject({ flagged: 1 });
    expect(asked).toHaveLength(2);
  });

  it("LST-11: with AI off, the rules merge a sure pair into the product used more, as Lantern's, and flag a close one", async () => {
    await db.aiProvider.deleteMany();
    const less = await product("Chilli flakes", 1);
    const more = await product("chili flakes", 2);
    await product("Basil");
    await product("fresh basil");

    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 1,
      flagged: 1,
    });
    expect(asked).toEqual([]);
    expect((await db.product.findUniqueOrThrow({ where: { id: less } })).deletedAt).not.toBeNull();
    expect(await db.listItem.count({ where: { productId: more } })).toBe(3);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "product.merge" } });
    expect(audit).toMatchObject({ actor: "system", actorId: null, entityId: more });
    expect(
      await db.productPair.findMany({
        select: { verdict: true, status: true, judge: true },
        orderBy: { verdict: "asc" },
      }),
    ).toEqual([
      { verdict: "same", status: "merged", judge: "rules" },
      { verdict: "close", status: "open", judge: "rules" },
    ]);

    // The next sweep raises nothing again.
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 0,
      flagged: 0,
    });
  });

  it("AI-7: with AI on, merges the rules' sure pairs without asking, and takes a rules flag the AI finds different off the list", async () => {
    await product("Chilli flakes");
    await product("chili flakes");
    await product("Basil");
    await product("fresh basil");
    answers = [JSON.stringify({ verdicts: [{ pair: 1, verdict: "different" }] })];

    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 1,
      merged: 1,
      flagged: 0,
    });
    const sent = lastPairs();
    expect(sent).toContain("fresh basil (pantry)");
    expect(sent).not.toContain("flakes");
    expect(
      await db.productPair.findFirstOrThrow({ where: { verdict: { not: "same" } } }),
    ).toMatchObject({
      verdict: "different",
      status: "done",
      judge: "ai",
    });

    // The AI's verdict stands: neither the rules nor the AI raise the pair again.
    expect(await findDuplicateProducts(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 0,
      flagged: 0,
    });
    expect(asked).toHaveLength(1);
  });
});
