// ai.int.test.ts: the AI routes: Settings' provider for admins only, the body's checks, None by default, and the
// status every screen reads, which says AI is off without contacting anything.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET as STATUS } from "../../ai/status/route";
import { DELETE, GET, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const PATH = "/api/v1/settings/ai";
const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/settings/ai", () => {
  it("AI-1: is for admins only", async () => {
    const body = { kind: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-x" };
    for (const [handler, method] of [
      [GET, "GET"],
      [PUT, "PUT"],
      [DELETE, "DELETE"],
    ] as const) {
      expect((await call(handler, method, PATH, { body })).status).toBe(401);
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        expect((await call(handler, method, PATH, { body, principal })).status).toBe(403);
      }
    }
  });

  it("AI-1: refuses an unknown kind, a server address that isn't http(s) or carries a password, and no model", async () => {
    for (const body of [
      { kind: "gemini", model: "x" },
      { kind: "openai", endpoint: "ftp://ollama.lan/v1", model: "llama3.2" },
      { kind: "openai", endpoint: "http://user:pass@ollama.lan/v1", model: "llama3.2" },
      { kind: "anthropic", model: "" },
    ]) {
      const response = await call(PUT, "PUT", PATH, { body, principal: seed.admin });
      expect(response.status).toBe(400);
    }
  });

  it("AI-1: answers None by default, and a 422 for Anthropic without a key", async () => {
    const read = await call(GET, "GET", PATH, { principal: seed.admin });
    expect(await read.json()).toEqual({ provider: null });
    const keyless = await call(PUT, "PUT", PATH, {
      body: { kind: "anthropic", model: "claude-opus-5-5" },
      principal: seed.admin,
    });
    expect(keyless.status).toBe(422);
    expect(await keyless.json()).toMatchObject({ code: "api_key_required" });
    expect((await call(DELETE, "DELETE", PATH, { principal: seed.admin })).status).toBe(204);
  });
});

describe("/api/v1/ai/status", () => {
  it("AI-1: tells the household's screens and displays that AI is off, but not the contributor", async () => {
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await call(STATUS, "GET", "/api/v1/ai/status", { principal });
      expect(await response.json()).toEqual({ enabled: false, vision: false });
    }
    const contributor = await call(STATUS, "GET", "/api/v1/ai/status", {
      principal: seed.contributor,
    });
    expect(contributor.status).toBe(403);
  });
});
