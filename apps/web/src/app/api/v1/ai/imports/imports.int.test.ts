// imports.int.test.ts: the AI import routes: adults and admins only, refused with AI off, and an unknown import a 404.

process.env.APP_BASE_URL = "http://localhost:3000";

import { getDb } from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET as GET_ONE } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const PATH = "/api/v1/ai/imports";
const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/ai/imports", () => {
  it("AI-2: is for adults and admins, never a child, a display, or the contributor", async () => {
    const body = { text: "Swimming on Tuesdays" };
    expect((await call(POST, "POST", PATH, { body })).status).toBe(401);
    for (const principal of [seed.child, seed.display, seed.contributor]) {
      expect((await call(POST, "POST", PATH, { body, principal })).status).toBe(403);
      expect((await call(GET, "GET", PATH, { principal })).status).toBe(403);
    }
  });

  it("AI-1: answers 409 ai_off with the provider at None, and lists nothing", async () => {
    const response = await call(POST, "POST", PATH, {
      body: { text: "Swimming on Tuesdays" },
      principal: seed.adult,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ai_off" });
    const list = await call(GET, "GET", PATH, { principal: seed.adult });
    expect(await list.json()).toEqual({ imports: [] });
  });

  it("AI-2: refuses empty text, and answers 404 for an unknown import", async () => {
    const empty = await call(POST, "POST", PATH, { body: { text: "  " }, principal: seed.adult });
    expect(empty.status).toBe(400);
    const id = "0190f3a0-0000-7000-8000-0000000000ff";
    const unknown = await call(GET_ONE, "GET", `${PATH}/${id}`, {
      principal: seed.adult,
      params: { id },
    });
    expect(unknown.status).toBe(404);
  });
});
