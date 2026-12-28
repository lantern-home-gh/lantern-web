// ideas.int.test.ts: AI meal ideas against a real Postgres, the provider answered by a fake fetch: AI off refuses, the
// prompt carries the preferences and the box and nothing else, a bad answer is asked for again once, and the limit.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AttemptLimiter } from "../devices/elevation";
import { getDb } from "../db";
import { ConflictError, ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import { suggestMealIdeas } from "./ideas";

const db = getDb();
let adult: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };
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
const IDEAS = JSON.stringify({
  ideas: [
    { title: "Tacos", note: "A favourite, not had in a while" },
    { title: "Lentil dal", note: "Vegetarian and quick" },
  ],
});

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "Rivera",
      timezone: "Europe/London",
      settings: { mealPreferences: "Vegetarian on Mondays; no mushrooms" },
    },
  });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "adult" } });
  const maya = await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } });
  await db.recipe.create({
    data: { title: "Tacos", servings: 4, tags: ["mexican"], favorite: true },
  });
  adult = { kind: "user", userId: "user-sam", memberId: sam.id, role: "adult" };
  child = { kind: "user", userId: "user-maya", memberId: maya.id, role: "child" };
});

beforeEach(async () => {
  asked.length = 0;
  answers = [IDEAS];
  await db.aiProvider.upsert({
    where: { singleton: true },
    create: { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2" },
    update: {},
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("suggestMealIdeas", () => {
  it("AI-5: is for adults and admins, and refuses with AI off without asking anyone", async () => {
    const deps = { fetch: fakeFetch, limiter: new AttemptLimiter(10, 3600) };
    await expect(suggestMealIdeas(db, child, deps)).rejects.toBeInstanceOf(ForbiddenError);
    await db.aiProvider.deleteMany();
    await expect(suggestMealIdeas(db, adult, deps)).rejects.toMatchObject({ code: "ai_off" });
    expect(asked).toEqual([]);
  });

  it("AI-5: sends the preferences and the box's titles and tags, and answers the ideas", async () => {
    const result = await suggestMealIdeas(db, adult, {
      fetch: fakeFetch,
      limiter: new AttemptLimiter(10, 3600),
    });
    expect(result.ideas.map((idea) => idea.title)).toEqual(["Tacos", "Lentil dal"]);
    const system = JSON.stringify(asked[0]?.messages[0]);
    expect(system).toContain("Vegetarian on Mondays; no mushrooms");
    expect(system).toContain("Tacos (mexican)");
  });

  it("AI-3: asks again once for an answer out of shape", async () => {
    answers = ["Here are some ideas!", IDEAS];
    const result = await suggestMealIdeas(db, adult, {
      fetch: fakeFetch,
      limiter: new AttemptLimiter(10, 3600),
    });
    expect(result.ideas).toHaveLength(2);
    expect(asked).toHaveLength(2);
  });

  it("AI-5: stops a person after ten an hour", async () => {
    const limiter = new AttemptLimiter(10, 3600);
    for (let index = 0; index < 10; index += 1) {
      await suggestMealIdeas(db, adult, { fetch: fakeFetch, limiter });
    }
    const eleventh = suggestMealIdeas(db, adult, { fetch: fakeFetch, limiter });
    await expect(eleventh).rejects.toBeInstanceOf(ConflictError);
    await expect(suggestMealIdeas(db, adult, { fetch: fakeFetch, limiter })).rejects.toMatchObject({
      code: "too_many_ideas",
    });
  });
});
