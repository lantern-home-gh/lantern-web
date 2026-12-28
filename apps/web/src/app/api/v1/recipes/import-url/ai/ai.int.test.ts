// ai.int.test.ts: POST /api/v1/recipes/import-url/ai against a 127.0.0.1 server (allowlisted) that serves TikTok
// pages, their covers, and an OpenAI-compatible provider answering with recorded bodies.

// A prose caption is read and saved with its cover, audited as the AI's; the same post again is `exists` with
// nothing sent; a page without a caption, a Facebook caption found only in part, a caption without a recipe, AI off,
// import off, a child, and the hour's limit are each refused with their own code.

import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { AttemptLimiter, getDb, readRecipeWithAi, type Principal } from "@app/core";
import { recipeImportResultSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../../events/test-support"));

process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";

const PAGES = new URL(
  "../../../../../../../../../packages/core/src/recipes/fixtures/",
  import.meta.url,
);
const ANSWERS = new URL(
  "../../../../../../../../../packages/core/src/ai/fixtures/",
  import.meta.url,
);

let seed: EventSeed;
let server: http.Server;
let base = "";
let jpeg: Buffer;
/** The bodies the provider was asked with, and the recorded answer it gives next. */
const asked: string[] = [];
let answer = "openai-caption.json";

/**
 * A TikTok page, its covers pointed at the local server.
 *
 * @param name - The fixture's file name.
 * @returns The page.
 */
function page(name: string): string {
  return readFileSync(new URL(name, PAGES), "utf8").replaceAll(
    "https:\\u002F\\u002Fcdn.tiktok.example\\u002Fobj\\u002F",
    `${base.replaceAll("/", "\\u002F")}\\u002Fimg\\u002F`,
  );
}

beforeAll(async () => {
  seed = await seedCalendar();
  jpeg = await sharp({ create: { width: 720, height: 1280, channels: 3, background: "#d04020" } })
    .jpeg()
    .toBuffer();
  server = http.createServer((request, response) => {
    const path = request.url ?? "/";
    if (path === "/v1/chat/completions") {
      let body = "";
      request.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on("end", () => {
        asked.push(body);
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(readFileSync(new URL(answer, ANSWERS)));
      });
    } else if (path.startsWith("/img/")) {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpeg);
    } else if (path.startsWith("/page/")) {
      response.writeHead(200, { "Content-Type": "text/html" }).end(page(path.slice(6)));
    } else if (path === "/plain") {
      response.writeHead(200, { "Content-Type": "text/html" }).end("<title>Plain</title><p>Hi</p>");
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

beforeEach(async () => {
  asked.length = 0;
  answer = "openai-caption.json";
  const db = getDb();
  await db.household.updateMany({ data: { settings: { recipeImport: true } } });
  await db.aiProvider.deleteMany();
  await db.aiProvider.create({
    data: { kind: "openai", endpoint: `${base}/v1`, model: "llama3.2" },
  });
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await seed.listener.stop();
  await getDb().$disconnect();
});

/**
 * Asks for a reading through the route.
 *
 * @param url - The link.
 * @param principal - Who asks; the adult by default.
 * @returns The response's status and body.
 */
async function read(url: string, principal: Principal = seed.adult) {
  const response = await call(POST, "POST", "/api/v1/recipes/import-url/ai", {
    principal,
    body: { url },
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("POST /api/v1/recipes/import-url/ai", () => {
  it("AI-6: reads a prose caption into a recipe with its cover, sent the caption alone, audited as the AI's", async () => {
    const { status, body } = await read(`${base}/page/tiktok-prose.html`);
    expect(status).toBe(201);
    const result = recipeImportResultSchema.parse(body);
    if (result.status !== "imported") throw new Error(`Not imported: ${result.status}`);
    expect(result.photo).toBe("stored");
    expect(result.servingsGuessed).toBe(false);
    expect(result.recipe).toMatchObject({
      title: "Garlic butter shrimp pasta",
      servings: 2,
      sourceUrl: "https://www.tiktok.com/@lantern.kitchen/video/7400000000000000004",
    });
    expect(asked).toHaveLength(1);
    const sent = JSON.parse(asked[0] ?? "{}") as { messages: { role: string; content: unknown }[] };
    const user = JSON.stringify(sent.messages.filter((message) => message.role === "user"));
    expect(user).toContain("Garlic butter shrimp pasta in 15 minutes");
    expect(user).not.toContain("lantern.kitchen");
    const audit = await getDb().auditLog.findFirstOrThrow({
      where: { action: "recipe.import", entityId: result.recipe.id },
    });
    expect(audit.diff).toMatchObject({ ai: true });

    // The same post again is the recipe already in the box, and nothing is sent.
    const again = await read(`${base}/page/tiktok-prose.html`);
    expect(again.body).toMatchObject({ status: "exists" });
    expect(asked).toHaveLength(1);
  });

  it("AI-6: refuses a page without a caption, one found only in part, and a caption the AI finds no recipe in", async () => {
    expect((await read(`${base}/plain`)).body).toMatchObject({ code: "no_caption" });
    // A Facebook description cut off would be saved as a recipe missing its end.
    expect((await read(`${base}/page/facebook-cut.html`)).body).toMatchObject({
      code: "no_caption",
    });
    expect(asked).toEqual([]);
    answer = "openai-no-recipe.json";
    const none = await read(`${base}/page/tiktok-no-recipe.html`);
    expect(none.status).toBe(422);
    expect(none.body).toMatchObject({ code: "no_recipe_in_text" });
  });

  it("AI-6: is for adults, and refused with AI off or import off, before anything is fetched", async () => {
    expect((await read(`${base}/page/tiktok-prose.html`, seed.child)).status).toBe(403);
    await getDb().aiProvider.deleteMany();
    const off = await read(`${base}/page/tiktok-prose.html`);
    expect(off.status).toBe(409);
    expect(off.body).toMatchObject({ code: "ai_off" });
    await getDb().household.updateMany({ data: { settings: { recipeImport: false } } });
    expect((await read(`${base}/page/tiktok-prose.html`)).body).toMatchObject({
      code: "import_disabled",
    });
    expect(asked).toEqual([]);
  });

  it("AI-6: stops at the hour's readings", async () => {
    const limiter = new AttemptLimiter(1, 3600);
    const options = { version: "test", readingLimiter: limiter, allowPrivateHosts: ["127.0.0.1"] };
    await readRecipeWithAi(getDb(), seed.adult, `${base}/page/tiktok-prose.html`, options);
    await expect(
      readRecipeWithAi(getDb(), seed.adult, `${base}/page/tiktok-prose.html`, options),
    ).rejects.toMatchObject({ code: "too_many_readings" });
  });
});
