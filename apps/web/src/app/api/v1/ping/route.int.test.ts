// route.int.test.ts: GET /api/v1/ping answers with the clock and the echo, and rejects a bad query with problem+json.

import { PROBLEM_CONTENT_TYPE, Temporal, nowInstant, pingResponseSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

const context = { params: Promise.resolve({}) };

describe("GET /api/v1/ping", () => {
  it("reports the current instant, and echoes the parameter", async () => {
    const before = nowInstant();

    const response = await GET(new Request("http://localhost/api/v1/ping?echo=hello"), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = pingResponseSchema.parse(await response.json());
    expect(body.echo).toBe("hello");
    expect(Temporal.Instant.compare(body.now, before)).toBeGreaterThanOrEqual(0);
  });

  it("leaves echo out when none was sent", async () => {
    const response = await GET(new Request("http://localhost/api/v1/ping"), context);

    expect(await response.json()).toEqual({ now: expect.any(String) as unknown });
  });

  it("rejects an echo over 100 characters with a problem", async () => {
    const response = await GET(
      new Request(`http://localhost/api/v1/ping?echo=${"x".repeat(101)}`),
      context,
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
    expect(await response.json()).toMatchObject({
      status: 400,
      code: "validation",
      issues: [{ path: "query.echo", code: "too_big" }],
    });
  });
});
