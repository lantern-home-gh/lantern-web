// route.int.test.ts: the web app manifests: one per surface, named and coloured for the environment, and 404 for any
// other file.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { call } from "../../api/v1/members/test-support";

vi.mock("@/server/principal", () => import("../../api/v1/members/test-support"));

const original = process.env.APP_ENV;

afterEach(() => {
  if (original === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = original;
});

afterAll(async () => {
  await getDb().$disconnect();
});

/**
 * Fetches one manifest.
 *
 * @param file - Its file name.
 * @returns The response.
 */
function manifest(file: string): Promise<Response> {
  return call(GET, "GET", `/manifests/${file}`, { params: { file } });
}

describe("GET /manifests/:file", () => {
  it("names the app and the display for production, without a session", async () => {
    process.env.APP_ENV = "prod";
    const app = await manifest("app.webmanifest");
    expect(app.status).toBe(200);
    expect(app.headers.get("content-type")).toBe("application/manifest+json");
    expect(await app.json()).toMatchObject({
      id: "/app",
      name: "Lantern",
      start_url: "/app",
      display: "standalone",
    });
    const display = await manifest("display.webmanifest");
    expect(await display.json()).toMatchObject({
      id: "/display",
      name: "Lantern Display",
      start_url: "/display",
      display: "fullscreen",
    });
  });

  it("says Dev outside production, in another colour", async () => {
    process.env.APP_ENV = "prod";
    const prod = (await (await manifest("app.webmanifest")).json()) as { theme_color: string };
    process.env.APP_ENV = "dev";
    const dev = (await (await manifest("app.webmanifest")).json()) as {
      name: string;
      theme_color: string;
    };
    expect(dev.name).toBe("Lantern Dev");
    expect(dev.theme_color).not.toBe(prod.theme_color);
  });

  it("is a 404 for any other file", async () => {
    expect((await manifest("other.webmanifest")).status).toBe(404);
  });
});
