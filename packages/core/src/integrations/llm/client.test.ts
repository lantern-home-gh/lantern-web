// client.test.ts: the LLM client against a fake fetch answering as Anthropic's API and an OpenAI-compatible server do:
// the request each sends, answers parsed and validated, and each failure's code. Nothing reaches the network.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { createLlmClient, type LlmConfig } from "./client";

const Answer = z.object({ ok: z.boolean(), items: z.array(z.string()) });
const REQUEST = {
  system: "Answer as JSON.",
  text: "Milk and eggs",
  schema: Answer,
  name: "test_answer",
} as const;

/** A request the fake saw. */
interface Seen {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

/**
 * A fake fetch answering every request the same way, and keeping what was sent.
 *
 * @param status - The answer's status.
 * @param body - Its JSON body.
 * @returns The fetch, and the requests it saw.
 */
function fakeFetch(status: number, body: unknown) {
  const seen: Seen[] = [];
  const handle = (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    seen.push({
      url,
      headers: new Headers(init?.headers),
      body: JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
        string,
        unknown
      >,
    });
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "request-id": "req_test" },
      }),
    );
  };
  const fetchFake: typeof fetch = handle;
  return { fetch: fetchFake, seen };
}

/**
 * An Anthropic message, as the Messages API answers.
 *
 * @param text - Its one text block.
 * @param stopReason - Why it stopped.
 * @returns The message.
 */
function anthropicMessage(text: string, stopReason = "end_turn") {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 20, output_tokens: 10 },
  };
}

const ANTHROPIC: LlmConfig = { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test" };
const OLLAMA: LlmConfig = {
  kind: "openai",
  endpoint: "http://ollama:11434/v1/",
  model: "llama3.2",
  apiKey: null,
};

describe("the Anthropic client", () => {
  it("AI-1: asks for the schema as structured output and returns the parsed answer", async () => {
    const fake = fakeFetch(200, anthropicMessage('{"ok":true,"items":["milk","eggs"]}'));
    const answer = await createLlmClient(ANTHROPIC, { fetch: fake.fetch }).complete(REQUEST);
    expect(answer).toEqual({ ok: true, items: ["milk", "eggs"] });
    const [request] = fake.seen;
    expect(request?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(request?.headers.get("x-api-key")).toBe("sk-ant-test");
    expect(request?.body).toMatchObject({
      model: "claude-opus-5-5",
      system: "Answer as JSON.",
      messages: [{ role: "user", content: [{ type: "text", text: "Milk and eggs" }] }],
      output_config: { format: { type: "json_schema" } },
    });
  });

  it("AI-3: an answer outside the schema is ai_bad_response", async () => {
    const fake = fakeFetch(200, anthropicMessage('{"ok":"yes"}'));
    await expect(
      createLlmClient(ANTHROPIC, { fetch: fake.fetch }).complete(REQUEST),
    ).rejects.toMatchObject({ code: "ai_bad_response" });
  });

  it("AI-1: a refusal is ai_refused, whatever text came with it", async () => {
    const fake = fakeFetch(200, anthropicMessage("", "refusal"));
    await expect(
      createLlmClient(ANTHROPIC, { fetch: fake.fetch }).complete(REQUEST),
    ).rejects.toMatchObject({ code: "ai_refused" });
  });

  it("AI-1: maps the API's failures to their codes", async () => {
    for (const [status, type, code] of [
      [401, "authentication_error", "ai_unauthorized"],
      [404, "not_found_error", "ai_unknown_model"],
      [429, "rate_limit_error", "ai_rate_limited"],
      [500, "api_error", "ai_bad_response"],
    ] as const) {
      const fake = fakeFetch(status, { type: "error", error: { type, message: "No." } });
      await expect(
        createLlmClient(ANTHROPIC, { fetch: fake.fetch }).complete(REQUEST),
      ).rejects.toMatchObject({ code });
    }
  });
});

describe("the OpenAI-compatible client", () => {
  it("AI-1: posts to the endpoint's chat completions with the schema, and reads the answer", async () => {
    const fake = fakeFetch(200, {
      choices: [{ message: { content: '{"ok":true,"items":["milk"]}' } }],
    });
    const answer = await createLlmClient(OLLAMA, { fetch: fake.fetch }).complete({
      ...REQUEST,
      images: [{ mediaType: "image/png", data: "iVBORw0KGgo=" }],
    });
    expect(answer).toEqual({ ok: true, items: ["milk"] });
    const [request] = fake.seen;
    expect(request?.url).toBe("http://ollama:11434/v1/chat/completions");
    expect(request?.headers.get("authorization")).toBeNull();
    expect(request?.body).toMatchObject({
      model: "llama3.2",
      messages: [
        { role: "system", content: "Answer as JSON." },
        {
          role: "user",
          content: [
            { type: "text", text: "Milk and eggs" },
            { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } },
          ],
        },
      ],
      response_format: { type: "json_schema", json_schema: { name: "test_answer", strict: true } },
    });
  });

  // Some local models wrap their JSON in a Markdown fence even when asked for JSON alone.
  it("AI-3: takes JSON out of a code fence, and sends a key only when there is one", async () => {
    const fake = fakeFetch(200, {
      choices: [{ message: { content: '```json\n{"ok":false,"items":[]}\n```' } }],
    });
    const config: LlmConfig = { ...OLLAMA, apiKey: "lm-key" };
    expect(await createLlmClient(config, { fetch: fake.fetch }).complete(REQUEST)).toEqual({
      ok: false,
      items: [],
    });
    expect(fake.seen[0]?.headers.get("authorization")).toBe("Bearer lm-key");
  });

  it("AI-3: an answer that isn't JSON in the schema is ai_bad_response", async () => {
    for (const content of ["Sure! Here you go.", '{"ok":1}', null]) {
      const fake = fakeFetch(200, { choices: [{ message: { content } }] });
      await expect(
        createLlmClient(OLLAMA, { fetch: fake.fetch }).complete(REQUEST),
      ).rejects.toMatchObject({ code: "ai_bad_response" });
    }
  });

  it("AI-1: maps statuses and a failed connection to their codes", async () => {
    for (const [status, code] of [
      [401, "ai_unauthorized"],
      [404, "ai_unknown_model"],
      [429, "ai_rate_limited"],
      [502, "ai_bad_response"],
    ] as const) {
      const fake = fakeFetch(status, { error: "no" });
      await expect(
        createLlmClient(OLLAMA, { fetch: fake.fetch }).complete(REQUEST),
      ).rejects.toMatchObject({ code });
    }
    const refused = (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
    await expect(
      createLlmClient(OLLAMA, { fetch: refused }).complete(REQUEST),
    ).rejects.toMatchObject({
      code: "ai_unreachable",
    });
  });
});
