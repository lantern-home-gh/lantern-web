// extract.test.ts: extraction against recorded model answers (fixtures/README.md), through the real client with a fake
// fetch: what the prompt tells the model, proposals matched to the household, and one retry for an answer that can't be.

// This is AI-3's acceptance: extraction prompts are tested with recorded model responses, for both kinds of provider.

import { readFileSync } from "node:fs";
import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import { createLlmClient } from "../integrations/llm/client";
import { extractionPrompt, extractProposals, type ExtractionContext } from "./extract";

const MAYA = "0190f3a0-0000-7000-8000-00000000a001";
const LEO = "0190f3a0-0000-7000-8000-00000000a002";
const GROCERY = "0190f3a0-0000-7000-8000-00000000b001";
const LUNCH = "0190f3a0-0000-7000-8000-00000000c001";

const CONTEXT: ExtractionContext = {
  today: Temporal.PlainDate.from("2026-10-24"),
  timeZone: "Europe/London",
  members: [
    { id: MAYA, name: "Maya" },
    { id: LEO, name: "Leo" },
  ],
  lists: [{ id: GROCERY, name: "Grocery" }],
  slots: [{ id: LUNCH, name: "Lunch" }],
};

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
 * A fake fetch that answers with the given bodies in turn, keeping what was asked.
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
    const body = bodies[asked.length - 1] ?? bodies.at(-1) ?? "{}";
    return Promise.resolve(
      new Response(body, {
        headers: { "content-type": "application/json", "request-id": "req_test" },
      }),
    );
  };
  const fetchFake: typeof fetch = answer;
  return { fetch: fetchFake, asked };
}

const NEWSLETTER = fixture("newsletter.txt");

/** What both providers' recorded answers come to, matched to the household. */
const EXPECTED = {
  events: [
    {
      title: "Year 4 trip to the Natural History Museum",
      date: Temporal.PlainDate.from("2026-11-12"),
      startTime: "09:00",
      endDate: null,
      endTime: "15:30",
      rrule: null,
      location: "Natural History Museum",
      notes: "Packed lunch",
      memberIds: [MAYA],
    },
    {
      title: "Swimming",
      date: Temporal.PlainDate.from("2026-11-03"),
      startTime: "16:00",
      endDate: null,
      endTime: "17:00",
      rrule: "FREQ=WEEKLY;BYDAY=TU",
      location: "Riverside Leisure Centre",
      notes: null,
      memberIds: [LEO],
    },
    {
      title: "PTA bake sale",
      date: Temporal.PlainDate.from("2026-11-20"),
      startTime: null,
      endDate: null,
      endTime: null,
      rrule: null,
      location: null,
      notes: "Bring cakes in the morning",
      memberIds: [],
    },
  ],
  // A list the household lacks is left for the reviewer to choose.
  listItems: [
    { text: "Paper plates", listId: GROCERY },
    { text: "Napkins", listId: null },
  ],
  meals: [{ date: Temporal.PlainDate.from("2026-11-12"), slotId: LUNCH, text: "Sandwiches" }],
  spending: [],
};

const GROCERIES = "0190f3a0-0000-7000-8000-00000000d001";

/** The household as an adult with the budget on sees it, with their spending categories (BUD-8). */
const BUDGETED: ExtractionContext = {
  ...CONTEXT,
  budget: {
    categories: [
      { id: GROCERIES, name: "Groceries" },
      { id: "0190f3a0-0000-7000-8000-00000000d002", name: "Household" },
    ],
    digits: 2,
    monthFirst: true,
  },
};

const RECEIPT = fixture("receipt.txt");

describe("extractionPrompt", () => {
  it("AI-3: tells the model today, the zone, and the household's names, and nothing more", () => {
    const prompt = extractionPrompt(CONTEXT);
    expect(prompt).toContain("Today is Saturday 2026-10-24");
    expect(prompt).toContain("Europe/London");
    expect(prompt).toContain("members are: Maya, Leo");
    expect(prompt).toContain("lists are: Grocery");
    expect(prompt).toContain("meal slots are: Lunch");
    expect(prompt).not.toContain(MAYA);
  });
});

describe("extractProposals", () => {
  it("AI-3: reads Anthropic's recorded answer into proposals matched to the household", async () => {
    const fake = recorded(fixture("anthropic-newsletter.json"));
    const client = createLlmClient(
      { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test" },
      { fetch: fake.fetch },
    );
    expect(await extractProposals(client, { text: NEWSLETTER }, CONTEXT)).toEqual(EXPECTED);
    expect(fake.asked).toHaveLength(1);
    expect(fake.asked[0]).toMatchObject({
      messages: [{ role: "user", content: [{ type: "text", text: NEWSLETTER }] }],
    });
  });

  it("AI-3: reads an OpenAI-compatible server's recorded answer, fenced as local models write it", async () => {
    const fake = recorded(fixture("openai-newsletter.json"));
    const client = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );
    expect(await extractProposals(client, { text: NEWSLETTER }, CONTEXT)).toEqual(EXPECTED);
  });

  // A model that writes a day that doesn't exist is told so once; its second answer is used.
  it("AI-3: asks again once for an impossible date, naming it, and uses the answer that comes back", async () => {
    const fake = recorded(
      fixture("openai-impossible-date.json"),
      fixture("openai-newsletter.json"),
    );
    const client = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );
    expect(await extractProposals(client, { text: NEWSLETTER }, CONTEXT)).toEqual(EXPECTED);
    expect(fake.asked).toHaveLength(2);
    expect(JSON.stringify(fake.asked[1])).toContain("events[0].date isn't a real YYYY-MM-DD date");
  });

  it("AI-3: fails with ai_bad_response after two answers that can't be used", async () => {
    const fake = recorded(fixture("openai-impossible-date.json"));
    const client = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );
    await expect(extractProposals(client, { text: NEWSLETTER }, CONTEXT)).rejects.toMatchObject({
      code: "ai_bad_response",
    });
    expect(fake.asked).toHaveLength(2);
  });

  it("AI-3: asks again once for an answer that isn't JSON, and doesn't retry the provider's own failures", async () => {
    const notJson = JSON.stringify({ choices: [{ message: { content: "Here are the events!" } }] });
    const fake = recorded(notJson, fixture("openai-newsletter.json"));
    const client = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );
    expect(await extractProposals(client, { text: NEWSLETTER }, CONTEXT)).toEqual(EXPECTED);
    const refusing: typeof fetch = () => Promise.resolve(new Response("{}", { status: 401 }));
    const unauthorized = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: refusing },
    );
    await expect(
      extractProposals(unauthorized, { text: NEWSLETTER }, CONTEXT),
    ).rejects.toMatchObject({
      code: "ai_unauthorized",
    });
  });
});

describe("BUD-8: spending from a receipt", () => {
  it("names the budget's categories and the household's date order, and asks for no spending without a budget", () => {
    const prompt = extractionPrompt(BUDGETED);
    expect(prompt).toContain("Its category is one of: Groceries, Household.");
    expect(prompt).toContain("put the month first");
    expect(extractionPrompt(CONTEXT)).toContain('Leave "spending" empty.');
  });

  it.each([
    ["anthropic-receipt.json", "Warehouse club, Springfield #482"],
    ["openai-receipt.json", "SPRINGFIELD #482"],
  ] as const)(
    "reads %s into one spending proposal, its category matched by name",
    async (file, payee) => {
      const fake = recorded(fixture(file));
      const client = file.startsWith("anthropic")
        ? createLlmClient(
            { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test" },
            { fetch: fake.fetch },
          )
        : createLlmClient(
            { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
            { fetch: fake.fetch },
          );
      const proposals = await extractProposals(client, { text: RECEIPT }, BUDGETED);
      expect(proposals.spending).toEqual([
        {
          payee,
          date: Temporal.PlainDate.from("2026-11-01"),
          amount: 6_794,
          categoryId: GROCERIES,
          // An answer from before #1774 has no parts, so it reads as one category, as it always did.
          parts: [],
        },
      ]);
      expect(proposals.events).toEqual([]);
    },
  );

  it("keeps no spending for an importer without a budget, though the model gave some", async () => {
    const fake = recorded(fixture("anthropic-receipt.json"));
    const client = createLlmClient(
      { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test" },
      { fetch: fake.fetch },
    );
    expect((await extractProposals(client, { text: RECEIPT }, CONTEXT)).spending).toEqual([]);
  });

  /**
   * An OpenAI-compatible answer giving one receipt split into parts.
   *
   * @param parts - Each part's category and total, as the model writes them.
   * @returns The response body.
   */
  const splitAnswer = (parts: { category: string | null; total: string }[]) =>
    JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              events: [],
              listItems: [],
              meals: [],
              spending: [
                {
                  payee: "Warehouse club",
                  date: "2026-11-01",
                  total: "67.94",
                  category: null,
                  parts,
                },
              ],
            }),
          },
        },
      ],
    });
  const openAi = (fake: ReturnType<typeof recorded>) =>
    createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );

  // #1774: a receipt split across categories keeps each one's part, matched by name, its first the receipt's category.
  it("reads a total per category, adding up to the receipt's, as its parts", async () => {
    const fake = recorded(
      splitAnswer([
        { category: "Groceries", total: "44.84" },
        { category: "household", total: "23.10" },
      ]),
    );
    const proposals = await extractProposals(openAi(fake), { text: RECEIPT }, BUDGETED);
    expect(proposals.spending).toEqual([
      {
        payee: "Warehouse club",
        date: Temporal.PlainDate.from("2026-11-01"),
        amount: 6_794,
        categoryId: GROCERIES,
        parts: [
          { categoryId: GROCERIES, amount: 4_484 },
          { categoryId: "0190f3a0-0000-7000-8000-00000000d002", amount: 2_310 },
        ],
      },
    ]);
    expect(extractionPrompt(BUDGETED)).toContain('"parts"');
  });

  it("asks again for parts that don't add up to the total, naming them", async () => {
    const fake = recorded(
      splitAnswer([
        { category: "Groceries", total: "44.84" },
        { category: "Household", total: "20.00" },
      ]),
      splitAnswer([
        { category: "Groceries", total: "44.84" },
        { category: "Household", total: "23.10" },
      ]),
    );
    const proposals = await extractProposals(openAi(fake), { text: RECEIPT }, BUDGETED);
    expect(proposals.spending[0]?.parts).toHaveLength(2);
    expect(fake.asked).toHaveLength(2);
    expect(JSON.stringify(fake.asked[1])).toContain("spending[0].parts add up to 6484");
  });

  it("asks again for a total written with a comma, naming it, rather than reading it as thousands", async () => {
    const fake = recorded(fixture("openai-receipt-comma.json"), fixture("openai-receipt.json"));
    const client = createLlmClient(
      { kind: "openai", endpoint: "http://ollama:11434/v1", model: "llama3.2", apiKey: null },
      { fetch: fake.fetch },
    );
    const proposals = await extractProposals(client, { text: RECEIPT }, BUDGETED);
    expect(proposals.spending[0]?.amount).toBe(6_794);
    expect(fake.asked).toHaveLength(2);
    expect(JSON.stringify(fake.asked[1])).toContain("spending[0].total");
  });
});
