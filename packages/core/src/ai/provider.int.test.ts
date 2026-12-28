// provider.int.test.ts: the household's AI provider against a real Postgres, its requests answered by a fake fetch:
// None makes no request at all, a save tests first, the stored key stays where it was entered, and removing is None.

// This is the server half of AI's acceptance (SPEC 6.11): with the provider at None, no AI request is made. The browser
// half is the E2E test with no AI on screen (#836).

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { decryptSecret, deriveKey } from "../crypto";
import { getDb } from "../db";
import { ConflictError, ForbiddenError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import {
  getAiProvider,
  getAiStatus,
  removeAiProvider,
  requireLlmClient,
  saveAiProvider,
  storedLlmClient,
} from "./provider";

const SECRET = "0123456789abcdef0123456789abcdef";
const KEY = "sk-ant-test-1f3e";

const db = getDb();
let admin: Principal = { kind: "anonymous" };
let adult: Principal = { kind: "anonymous" };
/** Every request the fake saw: its address and headers. */
const requests: { url: string; headers: Headers }[] = [];
/** How the fake answers: as Anthropic, as an OpenAI-compatible server, or refusing the key. */
let answer: "ok" | "unauthorized" = "ok";

const fakeFetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  requests.push({ url, headers: new Headers(init?.headers) });
  if (answer === "unauthorized") {
    const error = { type: "error", error: { type: "authentication_error", message: "No." } };
    return Promise.resolve(Response.json(error, { status: 401 }));
  }
  const text = '{"ok":true}';
  return Promise.resolve(
    Response.json(
      url.includes("anthropic")
        ? {
            id: "msg_test",
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [{ type: "text", text, citations: null }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 5, output_tokens: 5 },
          }
        : { choices: [{ message: { content: text } }] },
      { headers: { "request-id": "req_test" } },
    ),
  );
}) as typeof fetch;
const deps = { fetch: fakeFetch, secret: SECRET };

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const sam = await db.member.create({ data: { name: "Sam", color: "mint", role: "admin" } });
  const ana = await db.member.create({ data: { name: "Ana", color: "rose", role: "adult" } });
  admin = { kind: "user", userId: "user-sam", memberId: sam.id, role: "admin" };
  adult = { kind: "user", userId: "user-ana", memberId: ana.id, role: "adult" };
});

beforeEach(async () => {
  await db.aiProvider.deleteMany();
  requests.length = 0;
  answer = "ok";
});

afterAll(async () => {
  await db.$disconnect();
});

describe("None", () => {
  it("AI-1: is the default: AI is off, there is no client, and no request is made", async () => {
    expect(await getAiStatus(db, adult)).toEqual({ enabled: false, vision: false });
    expect(await getAiProvider(db, admin)).toBeNull();
    expect(await storedLlmClient(db, deps)).toBeNull();
    await expect(requireLlmClient(db, deps)).rejects.toBeInstanceOf(ConflictError);
    await expect(requireLlmClient(db, deps)).rejects.toMatchObject({ code: "ai_off" });
    expect(requests).toEqual([]);
  });
});

describe("saveAiProvider", () => {
  it("AI-1: is for admins only, and reads its status for everyone in the household", async () => {
    const body = {
      kind: "anthropic" as const,
      model: "claude-opus-5-5",
      apiKey: KEY,
      vision: true,
    };
    await expect(saveAiProvider(db, adult, body, deps)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getAiProvider(db, adult)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(removeAiProvider(db, adult)).rejects.toBeInstanceOf(ForbiddenError);
    expect(requests).toEqual([]);
  });

  it("AI-1: tests Anthropic with its key, then saves it encrypted, and AI is on", async () => {
    const body = {
      kind: "anthropic" as const,
      model: "claude-opus-5-5",
      apiKey: KEY,
      vision: true,
    };
    expect(await saveAiProvider(db, admin, body, deps)).toEqual({
      kind: "anthropic",
      endpoint: null,
      model: "claude-opus-5-5",
      vision: true,
      hasKey: true,
    });
    expect(requests.map((request) => request.headers.get("x-api-key"))).toEqual([KEY]);
    const row = await db.aiProvider.findUniqueOrThrow({ where: { singleton: true } });
    expect(row.apiKeyEncrypted).not.toContain(KEY);
    expect(decryptSecret(deriveKey(SECRET, "ai-api-key"), row.apiKeyEncrypted ?? "")).toBe(KEY);
    expect(await getAiStatus(db, adult)).toEqual({ enabled: true, vision: true });
    // The stored client sends the decrypted key.
    const client = await requireLlmClient(db, deps);
    await client.complete({
      system: "s",
      text: "t",
      schema: z.object({ ok: z.boolean() }),
      name: "n",
    });
    expect(requests.at(-1)?.headers.get("x-api-key")).toBe(KEY);
  });

  it("AI-1: refuses Anthropic without a key, and saves nothing when the test fails", async () => {
    const keyless = { kind: "anthropic" as const, model: "claude-opus-5-5", vision: true };
    await expect(saveAiProvider(db, admin, keyless, deps)).rejects.toMatchObject({
      code: "api_key_required",
    });
    answer = "unauthorized";
    const attempt = saveAiProvider(db, admin, { ...keyless, apiKey: "wrong" }, deps);
    await expect(attempt).rejects.toBeInstanceOf(ValidationFailedError);
    await expect(attempt).rejects.toMatchObject({ code: "ai_unauthorized" });
    expect(await db.aiProvider.count()).toBe(0);
  });

  // The stored key goes only where it was entered for, so an admin's session alone can't send it to a server of an
  // attacker's choosing.
  it("AI-1: keeps the stored key for the same provider, but never sends it to another server", async () => {
    const server = {
      kind: "openai" as const,
      endpoint: "http://ollama.lan:11434/v1/",
      model: "llama3.2",
      apiKey: "local-key",
      vision: false,
    };
    expect(await saveAiProvider(db, admin, server, deps)).toMatchObject({
      endpoint: "http://ollama.lan:11434/v1",
      hasKey: true,
    });
    // The same server without a key in the body: the stored one is kept.
    const keyless = { ...server, apiKey: undefined };
    await saveAiProvider(db, admin, { ...keyless, model: "qwen3" }, deps);
    expect(requests.at(-1)?.headers.get("authorization")).toBe("Bearer local-key");
    const elsewhere = { ...keyless, endpoint: "http://attacker.example/v1" };
    expect(await saveAiProvider(db, admin, elsewhere, deps)).toMatchObject({ hasKey: false });
    expect(requests.at(-1)).toMatchObject({ url: "http://attacker.example/v1/chat/completions" });
    expect(requests.at(-1)?.headers.get("authorization")).toBeNull();
  });

  it("AI-1: setting None removes the provider and its key, repeatably, and AI is off again", async () => {
    await saveAiProvider(
      db,
      admin,
      { kind: "anthropic", model: "claude-opus-5-5", apiKey: KEY, vision: true },
      deps,
    );
    await removeAiProvider(db, admin);
    await removeAiProvider(db, admin);
    expect(await getAiStatus(db, adult)).toEqual({ enabled: false, vision: false });
    const audits = await db.auditLog.findMany({
      where: { entity: "ai_provider" },
      orderBy: { createdAt: "asc" },
    });
    // The earlier tests' saves are audited too; this test's are the last two.
    expect(audits.map((audit) => audit.action).slice(-2)).toEqual(["ai.connect", "ai.disconnect"]);
    expect(JSON.stringify(audits)).not.toContain(KEY);
  });
});
