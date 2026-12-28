// route.int.test.ts: GET /healthz answers without the database, and reports the build it runs.

import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /healthz", () => {
  it("reports ok with the build's version and SHA, uncached", async () => {
    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    // Tests run without a build, so the fallbacks apply.
    expect(await response.json()).toEqual({ status: "ok", version: "dev", sha: "unknown" });
  });
});
