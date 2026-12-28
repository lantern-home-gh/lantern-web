// recipe-text.test.ts: reading a caption into a recipe against recorded model answers (fixtures/README.md, Captions),
// through the real client with a fake fetch, and the checks that keep the model to the caption's words.

// An invented ingredient is asked about again, then refused; a caption without a recipe reads as none; the caption is
// all the model is sent.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createLlmClient } from "../integrations/llm/client";
import { checkedRecipe, readRecipeText } from "./recipe-text";

/**
 * A fixture's text.
 *
 * @param name - The file in fixtures/.
 * @returns Its contents.
 */
function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
}

/**
 * A fetch that answers each request with the next recorded body, and keeps what was asked.
 *
 * @param bodies - The recorded answers, one per request.
 * @returns The fetch, and the requests' bodies.
 */
function recorded(...bodies: string[]) {
  const asked: Record<string, unknown>[] = [];
  const answer = (_input: string | URL | Request, init?: RequestInit) => {
    asked.push(
      JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>,
    );
    return Promise.resolve(
      new Response(bodies[asked.length - 1] ?? bodies.at(-1) ?? "{}", {
        headers: { "content-type": "application/json", "request-id": "req_test" },
      }),
    );
  };
  const fetchFake: typeof fetch = answer;
  return { fetch: fetchFake, asked };
}

/**
 * A local model's client, answered by recorded bodies.
 *
 * @param bodies - The recorded answers.
 * @returns The client and what it was asked.
 */
function localModel(...bodies: string[]) {
  const fake = recorded(...bodies);
  const client = createLlmClient(
    { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
    { fetch: fake.fetch },
  );
  return { client, asked: fake.asked };
}

const CAPTION = fixture("caption.txt").trim();

const EXPECTED = {
  title: "Garlic butter shrimp pasta",
  servings: 2,
  prepMinutes: null,
  cookMinutes: 15,
  ingredientLines: [
    "200g spaghetti",
    "3 tbsp butter",
    "4 cloves of garlic",
    "300g peeled shrimp",
    "a squeeze of lemon",
    "a handful of parsley",
  ],
  steps: [
    { text: "Boil 200g spaghetti in salted water." },
    { text: "Meanwhile melt 3 tbsp butter in a pan with 4 cloves of garlic." },
    { text: "Add 300g peeled shrimp and cook for 3 minutes." },
    { text: "Toss in the pasta with a squeeze of lemon and a handful of parsley." },
  ],
};

describe("readRecipeText", () => {
  it("AI-6: reads Anthropic's recorded answer, sent the caption alone", async () => {
    const fake = recorded(fixture("anthropic-caption.json"));
    const client = createLlmClient(
      { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test" },
      { fetch: fake.fetch },
    );
    expect(await readRecipeText(client, CAPTION)).toEqual(EXPECTED);
    expect(fake.asked).toHaveLength(1);
    expect(fake.asked[0]).toMatchObject({
      messages: [{ role: "user", content: [{ type: "text", text: CAPTION }] }],
    });
  });

  it("AI-6: reads an OpenAI-compatible server's recorded answer, fenced as local models write it", async () => {
    const { client } = localModel(fixture("openai-caption.json"));
    expect(await readRecipeText(client, CAPTION)).toEqual(EXPECTED);
  });

  // A model that adds what the caption never says is told so, once; the second answer stands or fails.
  it("AI-6: asks again about an ingredient the caption doesn't name, saying which", async () => {
    const { client, asked } = localModel(
      fixture("openai-invented-ingredient.json"),
      fixture("openai-caption.json"),
    );
    expect(await readRecipeText(client, CAPTION)).toEqual(EXPECTED);
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(asked[1])).toContain("100ml double cream");
  });

  it("AI-6: fails with ai_bad_response when the second answer invents one too", async () => {
    const { client } = localModel(fixture("openai-invented-ingredient.json"));
    await expect(readRecipeText(client, CAPTION)).rejects.toMatchObject({
      code: "ai_bad_response",
    });
  });

  it("AI-6: reads a caption without a recipe as none", async () => {
    const { client } = localModel(fixture("openai-no-recipe.json"));
    expect(await readRecipeText(client, "Full recipe on my blog, link in bio!")).toBeNull();
  });
});

describe("checkedRecipe", () => {
  const answer = {
    found: true,
    title: " Shrimp pasta ",
    servings: 2,
    prepMinutes: 5,
    cookMinutes: 10,
    ingredients: [
      { section: "For the pasta:", lines: ["200g spaghetti", " "] },
      { section: null, lines: ["3 tbsp butter"] },
    ],
    steps: [{ section: "Sauce", steps: ["Melt the butter.", ""] }],
  };

  it("AI-6: writes sections as the recipe box reads them, a line ending in a colon, and trims", () => {
    expect(checkedRecipe(answer, "200g spaghetti and 3 tbsp butter")).toEqual({
      recipe: {
        title: "Shrimp pasta",
        servings: 2,
        prepMinutes: 5,
        cookMinutes: 10,
        ingredientLines: ["For the pasta:", "200g spaghetti", "3 tbsp butter"],
        steps: [{ text: "Melt the butter.", section: "Sauce" }],
      },
    });
  });

  it("AI-6: names each problem: no title, servings out of range, no ingredients, an amount alone in common", () => {
    const checked = checkedRecipe(
      {
        ...answer,
        title: "",
        servings: 0,
        ingredients: [{ section: null, lines: ["200g cream"] }],
      },
      "200g spaghetti",
    );
    expect(checked).toEqual({
      problems: [
        "title is empty.",
        "servings must be from 1 to 100, or null.",
        'ingredients[0].lines[0] "200g cream" isn\'t in the caption.',
      ],
    });
    expect(checkedRecipe({ ...answer, ingredients: [] }, "spaghetti")).toMatchObject({
      problems: ["ingredients are empty."],
    });
  });

  // Lines copied from a Japanese caption kept no words (no spaces, amounts inside them), so a faithful answer was
  // refused as invented, twice, and the import failed (#1381).
  it("AI-6: takes ingredients copied from a Japanese caption, and still catches one it invents", () => {
    const caption = "親子丼🍳 材料：鶏もも肉200g、卵3個、玉ねぎ1/2個、砂糖 小さじ1、醤油 大さじ2";
    const japanese = {
      ...answer,
      title: "親子丼",
      ingredients: [
        { section: null, lines: ["鶏もも肉200g", "卵3個", "砂糖 小さじ1", "醤油 大さじ2"] },
      ],
      steps: [{ section: null, steps: ["煮る。"] }],
    };
    expect(checkedRecipe(japanese, caption)).toMatchObject({
      recipe: { ingredientLines: ["鶏もも肉200g", "卵3個", "砂糖 小さじ1", "醤油 大さじ2"] },
    });
    const invented = {
      ...japanese,
      ingredients: [{ section: null, lines: ["卵3個", "牛乳 200ml"] }],
    };
    expect(checkedRecipe(invented, caption)).toEqual({
      problems: ['ingredients[0].lines[1] "牛乳 200ml" isn\'t in the caption.'],
    });
  });

  it("AI-6: an answer that found nothing is none, whatever else it holds", () => {
    expect(checkedRecipe({ ...answer, found: false }, "")).toBeNull();
  });
});
