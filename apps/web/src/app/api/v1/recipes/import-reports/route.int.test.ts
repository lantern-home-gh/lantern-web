// route.int.test.ts: POST /api/v1/recipes/import-reports against a fake intake on 127.0.0.1 that records each report
// and answers with the status a test sets.

// Who may send one, the report the intake gets for a corrected import, a body out of shape, a recipe with nothing to
// report, the off switch, and the intake's refusals. The adult sends 3 reports in all, under the hour's 10.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";
process.env.APP_VERSION = "1.0.0-test";

import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRecipe, getDb, keepImportRead, updateRecipe } from "@app/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { POST } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
let server: http.Server;
let intake = "";
let status = 201;
let recipeId = "";
const received: unknown[] = [];

const post = (principal = seed.adult, body: unknown = { recipeId, note: "Salt went missing." }) =>
  call(POST, "POST", "/api/v1/recipes/import-reports", { principal, body });

beforeAll(async () => {
  seed = await seedCalendar();
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
      response.writeHead(status, { "content-type": "application/json" }).end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  intake = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/import-reports`;
  // An Instagram reel imported with its title read as an ingredient, then corrected.
  const recipe = await createRecipe(getDb(), seed.adult, {
    title: "15 Minute Lemon Caper Cod",
    sourceUrl: "https://www.instagram.com/reel/abc123/",
    ingredientLines: ["15 Minute Lemon Caper Cod", "2 cod fillets"],
  });
  recipeId = recipe.id;
  await keepImportRead(getDb(), {
    link: recipe.sourceUrl ?? "",
    importer: "user:test",
    outcome: "imported",
    recipeId,
    caption: "15 Minute Lemon Caper Cod\n2 cod fillets",
    read: {
      title: "15 Minute Lemon Caper Cod",
      ingredientLines: ["15 Minute Lemon Caper Cod", "2 cod fillets"],
      steps: [],
      servings: null,
      photo: false,
    },
  });
  await updateRecipe(getDb(), seed.adult, recipeId, {
    title: "Lemon Caper Cod",
    ingredientLines: ["2 cod fillets"],
  });
});

afterAll(async () => {
  await seed.listener.stop();
  await new Promise((resolve) => {
    server.close(resolve);
  });
});

beforeEach(() => {
  process.env.APP_IMPORT_REPORTS_URL = intake;
  status = 201;
  received.length = 0;
});

describe("POST /api/v1/recipes/import-reports", () => {
  it("FB-5: answers 401 without credentials and 403 for a child, the contributor, and a display, sending nothing", async () => {
    const anonymous = await call(POST, "POST", "/api/v1/recipes/import-reports", {
      body: { recipeId },
    });
    expect(anonymous.status).toBe(401);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await post(principal)).status).toBe(403);
    }
    expect(received).toEqual([]);
  });

  it("FB-5: refuses a body out of shape and a recipe with nothing to report", async () => {
    expect((await post(seed.adult, { recipeId: "nope" })).status).toBe(400);
    expect((await post(seed.adult, { recipeId, link: "https://example.org" })).status).toBe(400);
    const plain = await createRecipe(getDb(), seed.adult, { title: "Toast" });
    const nothing = await post(seed.adult, { recipeId: plain.id });
    expect(nothing.status).toBe(409);
    expect(((await nothing.json()) as { code: string }).code).toBe("nothing_to_report");
    expect(received).toEqual([]);
  });

  it("FB-5: answers 409 import_reports_off while the install has turned reports off", async () => {
    process.env.APP_IMPORT_REPORTS_URL = "";
    const response = await post();
    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe("import_reports_off");
  });

  it("FB-5: words the intake's refusals, then sends the report once and answers 204", async () => {
    status = 429;
    const limited = await post();
    expect(limited.status).toBe(422);
    expect(((await limited.json()) as { code: string }).code).toBe("too_many_reports");
    status = 503;
    const refused = await post();
    expect(refused.status).toBe(502);
    expect(((await refused.json()) as { code: string }).code).toBe("report_not_sent");

    status = 201;
    received.length = 0;
    expect((await post()).status).toBe(204);
    expect(received).toEqual([
      expect.objectContaining({
        version: "1.0.0-test",
        site: "instagram",
        sentBy: "person",
        note: "Salt went missing.",
        read: expect.objectContaining({ title: "15 Minute Lemon Caper Cod" }) as unknown,
        saved: expect.objectContaining({
          title: "Lemon Caper Cod",
          ingredientLines: ["2 cod fillets"],
        }) as unknown,
        counts: expect.objectContaining({ titleChanged: true, ingredientsRemoved: 1 }) as unknown,
      }),
    ]);
    const again = await post();
    expect(again.status).toBe(409);
    expect(((await again.json()) as { code: string }).code).toBe("already_reported");
  });
});
