// duplicate-checks.int.test.ts: when the duplicate check runs and what adults do with its pairs, against a real
// Postgres with the provider answered by a fake fetch.

// The first check looks at every product and later ones only at new products, sending nothing when there are none; a
// failing provider's code is kept until a run succeeds; a pair is merged into the product chosen or kept apart; and
// Find duplicates needs AI on, an adult, and stays under its hourly limit.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { ForbiddenError, NotFoundError, UnavailableError } from "../errors";
import type { Principal } from "../principal";
import {
  DUPLICATES_QUEUE,
  checkForDuplicates,
  decideDuplicatePair,
  listDuplicatePairs,
  requestDuplicateCheck,
} from "./duplicate-checks";

const db = getDb();
const asked: unknown[] = [];
let answers: (string | null)[] = [];

// Answers each request with the next answer, the last one again after that; null answers 500, as a failing provider
// does.
const fakeFetch: typeof fetch = (_input, init) => {
  asked.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
  const content = answers[Math.min(asked.length, answers.length) - 1];
  return Promise.resolve(
    content === null
      ? new Response("down", { status: 500 })
      : Response.json({ choices: [{ message: { content: content ?? "" } }] }),
  );
};
const CLOSE = JSON.stringify({ verdicts: [{ pair: 1, verdict: "close" }] });

let adult: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };

/**
 * Makes a product.
 *
 * @param name - Its name.
 * @returns Its id.
 */
async function product(name: string): Promise<string> {
  return (
    await db.product.create({ data: { name, keys: { create: { key: name.toLowerCase() } } } })
  ).id;
}

beforeEach(async () => {
  asked.length = 0;
  answers = [CLOSE];
  await db.auditLog.deleteMany();
  await db.productPair.deleteMany();
  await db.duplicateCheck.deleteMany();
  await db.productKey.deleteMany();
  await db.product.deleteMany();
  await db.member.deleteMany();
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const kit = await db.member.create({ data: { name: "Kit", color: "lime", role: "child" } });
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  child = { kind: "user", userId: "user-kit", memberId: kit.id, role: "child" };
  await db.aiProvider.upsert({
    where: { singleton: true },
    create: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    update: {},
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("checkForDuplicates", () => {
  // Every 15 minutes, a household that added nothing must cost nothing.
  it("AI-7: looks at every product first, then only at new ones, and sends nothing when there are none", async () => {
    await product("Parmesan");
    await product("Parmesan cheese");
    expect(await checkForDuplicates(db, { fetch: fakeFetch })).toMatchObject({ flagged: 1 });
    expect(
      (await db.duplicateCheck.findUniqueOrThrow({ where: { singleton: true } })).checkedAt,
    ).not.toBeNull();

    expect(await checkForDuplicates(db, { fetch: fakeFetch })).toEqual({
      judged: 0,
      merged: 0,
      flagged: 0,
      split: 0,
    });
    expect(asked).toHaveLength(1);

    // Only pairs with the new product: it is close to "Parmesan", not to "Parmesan cheese".
    await product("Grated parmesan");
    expect(await checkForDuplicates(db, { fetch: fakeFetch })).toMatchObject({ judged: 1 });
  });

  it("AI-7: keeps a failing provider's code until a run succeeds", async () => {
    // A pair the rules pass over, so the run has to ask the provider.
    await product("Cream");
    await product("Heavy cream");
    answers = [null];
    await expect(checkForDuplicates(db, { fetch: fakeFetch, full: true })).rejects.toBeInstanceOf(
      UnavailableError,
    );
    const failed = await db.duplicateCheck.findUniqueOrThrow({ where: { singleton: true } });
    expect(failed.errorCode).not.toBeNull();
    expect(failed.checkedAt).toBeNull();
    answers = [CLOSE];
    await checkForDuplicates(db, { fetch: fakeFetch, full: true });
    expect(
      (await db.duplicateCheck.findUniqueOrThrow({ where: { singleton: true } })).errorCode,
    ).toBeNull();
  });
});

describe("the pairs waiting", () => {
  /**
   * Leaves one close pair waiting.
   *
   * @returns The pair's id and its two products.
   */
  async function waiting(): Promise<{ id: string; a: string; b: string }> {
    // A pair the rules pass over, flagged by the provider's close.
    const [a, b] = [await product("Cream"), await product("Heavy cream")];
    await checkForDuplicates(db, { fetch: fakeFetch, full: true });
    const [pair] = await listDuplicatePairs(db, adult);
    if (pair === undefined) throw new Error("No pair waits.");
    return { id: pair.id, a, b };
  }

  it("AI-7: lists a close pair with each product's uses, and merges it into the product chosen", async () => {
    const { id, a, b } = await waiting();
    const [pair] = await listDuplicatePairs(db, adult);
    expect(pair?.products.map((side) => side.uses)).toEqual([0, 0]);
    await expect(decideDuplicatePair(db, child, id, { into: a })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      decideDuplicatePair(db, adult, id, { into: "0199a7d2-0000-7000-8000-000000000009" }),
    ).rejects.toMatchObject({
      code: "not_in_pair",
    });

    await decideDuplicatePair(db, adult, id, { into: b });
    expect((await db.product.findUniqueOrThrow({ where: { id: a } })).deletedAt).not.toBeNull();
    expect(await db.productPair.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "merged",
      decidedById: adult.kind === "user" ? adult.memberId : null,
    });
    expect(await listDuplicatePairs(db, adult)).toEqual([]);
    // Decided once: a second decision finds nothing waiting.
    await expect(decideDuplicatePair(db, adult, id, "not_same")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  // The run read the pairs before asking the provider; an adult's Not the same pressed during the request must stand,
  // since a merge can't be undone, and mustn't be reopened or overwritten either.
  it.each(["same", "close", "different"])(
    "LST-11, AI-7: a pair kept apart while the AI is asked is never merged, reopened, or overwritten (%s)",
    async (verdict) => {
      const [a, b] = [await product("Parmesan"), await product("Parmesan cheese")];
      const keptApart: typeof fetch = async () => {
        // The rules flagged the pair before the request; the adult keeps it apart while it's in flight.
        const [pair] = await listDuplicatePairs(db, adult);
        if (pair === undefined) throw new Error("No pair waits.");
        await decideDuplicatePair(db, adult, pair.id, "not_same");
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ verdicts: [{ pair: 1, verdict }] }) } }],
        });
      };

      expect(await checkForDuplicates(db, { fetch: keptApart, full: true })).toMatchObject({
        merged: 0,
        flagged: 0,
      });
      expect(await db.product.count({ where: { id: { in: [a, b] }, deletedAt: null } })).toBe(2);
      expect(await db.productPair.findFirstOrThrow()).toMatchObject({
        status: "not_same",
        decidedById: adult.kind === "user" ? adult.memberId : null,
      });
      expect(await db.auditLog.count({ where: { action: "product.merge" } })).toBe(0);
    },
  );

  // A run that merged the pair first leaves nothing for the adult to decide.
  it("AI-7: refuses a decision on a pair no longer open", async () => {
    const { id, b } = await waiting();
    await db.productPair.update({ where: { id }, data: { status: "done" } });
    await expect(decideDuplicatePair(db, adult, id, { into: b })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await db.product.count({ where: { deletedAt: null } })).toBe(2);
  });

  it("AI-7: keeps a pair apart for good, and never asks about it again", async () => {
    const { id } = await waiting();
    await decideDuplicatePair(db, adult, id, "not_same");
    expect((await db.productPair.findUniqueOrThrow({ where: { id } })).status).toBe("not_same");
    expect(await checkForDuplicates(db, { fetch: fakeFetch, full: true })).toMatchObject({
      judged: 0,
    });
  });
});

describe("requestDuplicateCheck", () => {
  it("LST-11: queues a check over every product for an adult, with or without AI, five times an hour", async () => {
    const sent: string[] = [];
    const deps = {
      limiter: new AttemptLimiter(5, 3600),
      send: (queue: string) => Promise.resolve(sent.push(queue)),
    };
    await expect(requestDuplicateCheck(child, deps)).rejects.toBeInstanceOf(ForbiddenError);
    for (let index = 0; index < 4; index += 1) await requestDuplicateCheck(adult, deps);
    await db.aiProvider.deleteMany();
    await requestDuplicateCheck(adult, deps);
    expect(sent).toEqual(Array.from({ length: 5 }, () => DUPLICATES_QUEUE));
    await expect(requestDuplicateCheck(adult, deps)).rejects.toMatchObject({
      code: "too_many_checks",
    });
  });
});
