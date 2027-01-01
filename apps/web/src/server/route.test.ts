// route.test.ts: defineRoute with real Request objects: the order of its checks, the problem+json it answers with for
// each failure, and what a handler receives when everything is in order.

import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from "@app/core";
import { PROBLEM_CONTENT_TYPE, Temporal, instantSchema } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { logger } from "./logger";
import type { PrincipalResolver } from "./principal";
import { defineRoute, json, noContent, type NextRouteContext } from "./route";

const user: PrincipalResolver = (request) =>
  Promise.resolve(
    request.headers.get("x-test-user") === null
      ? null
      : { kind: "user", userId: "u1", memberId: null, role: null },
  );

const params = (values: Record<string, string> = {}): NextRouteContext => ({
  params: Promise.resolve(values),
});

/**
 * Reads a problem+json response, checking its media type and cache header on the way.
 *
 * @param response - The response.
 * @returns Its body.
 */
async function problem(response: Response): Promise<Record<string, unknown>> {
  expect(response.headers.get("Content-Type")).toBe(PROBLEM_CONTENT_TYPE);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return (await response.json()) as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.APP_BASE_URL;
});

describe("defineRoute", () => {
  // #1501: Next.js passes `params: undefined` to a route without dynamic segments; reading it as a promise threw
  // outside the wrapper's error handling, so every such route answered an empty 500 in a real server.
  it("answers a route without dynamic segments, which Next.js gives no params", async () => {
    const GET = defineRoute({
      method: "GET",
      auth: "public",
      handler: () => ({ complete: false }),
    });

    const response = await GET(new Request("http://localhost/api/v1/setup/status"), {
      params: undefined,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ complete: false });
  });

  it("answers a failing route without dynamic segments with problem+json, logged by its path", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const GET = defineRoute({
      method: "GET",
      auth: "public",
      handler: () => {
        throw new Error("boom");
      },
    });

    const response = await GET(new Request("http://localhost/api/v1/ping"), {});

    expect(response.status).toBe(500);
    expect(await problem(response)).toMatchObject({ code: "internal" });
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/api/v1/ping" }),
      expect.any(String),
    );
  });

  it("gives the handler the parsed params, query, and body, and sends its result as JSON", async () => {
    const seen: unknown[] = [];
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      params: z.object({ id: z.string() }),
      query: z.object({ members: z.array(z.string()).optional(), verbose: z.string().optional() }),
      body: z.object({ title: z.string(), at: instantSchema }),
      handler: ({ params: given, query, body, principal }) => {
        seen.push(given, query, body, principal);
        return { ok: true, at: body.at };
      },
    });

    const response = await POST(
      new Request("http://localhost/api/v1/events/e1?members=a&members=b&verbose=1", {
        method: "POST",
        body: JSON.stringify({ title: "Dentist", at: "2026-10-16T09:00:00Z" }),
      }),
      params({ id: "e1" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, at: "2026-10-16T09:00:00Z" });
    expect(seen).toEqual([
      { id: "e1" },
      { members: ["a", "b"], verbose: "1" },
      { title: "Dentist", at: Temporal.Instant.from("2026-10-16T09:00:00Z") },
      { kind: "anonymous" },
    ]);
  });

  it("passes a Response from the handler through, so 201 and 204 are possible", async () => {
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      handler: () => json({ id: 1 }, 201),
    });
    const DELETE = defineRoute({ method: "DELETE", auth: "public", handler: () => noContent() });

    const created = await POST(new Request("http://localhost/x", { method: "POST" }), params());
    const deleted = await DELETE(new Request("http://localhost/x", { method: "DELETE" }), params());

    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ id: 1 });
    expect(deleted.status).toBe(204);
  });

  it("answers 400 with the issues, under the part's path, when a schema rejects the input", async () => {
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      query: z.object({ echo: z.string().max(3) }),
      body: z.object({ title: z.string() }),
      handler: () => ({}),
    });

    const response = await POST(
      new Request("http://localhost/x?echo=toolong", { method: "POST", body: "{}" }),
      params(),
    );

    expect(response.status).toBe(400);
    expect(await problem(response)).toEqual({
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      detail: "The query failed validation.",
      code: "validation",
      issues: [{ path: "query.echo", message: expect.any(String) as unknown, code: "too_big" }],
    });
  });

  it("answers 400 when the body isn't JSON, and when it's empty but required", async () => {
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      body: z.object({ title: z.string() }),
      handler: () => ({}),
    });

    const notJson = await POST(
      new Request("http://localhost/x", { method: "POST", body: "{" }),
      params(),
    );
    const empty = await POST(new Request("http://localhost/x", { method: "POST" }), params());

    expect(notJson.status).toBe(400);
    expect(await problem(notJson)).toMatchObject({ code: "invalid_json" });
    expect(empty.status).toBe(400);
    expect(await problem(empty)).toMatchObject({
      code: "validation",
      issues: [{ path: "body", code: "invalid_type" }],
    });
  });

  it("answers 401 when auth is required and nobody is signed in, and resolves the principal otherwise", async () => {
    let seen: unknown;
    const GET = defineRoute(
      {
        method: "GET",
        auth: "required",
        handler: ({ principal }) => {
          seen = principal;
          return {};
        },
      },
      { resolvers: [user] },
    );

    const anonymous = await GET(new Request("http://localhost/x"), params());
    const signedIn = await GET(
      new Request("http://localhost/x", { headers: { "x-test-user": "1" } }),
      params(),
    );

    expect(anonymous.status).toBe(401);
    expect(await problem(anonymous)).toMatchObject({
      title: "Unauthorized",
      code: "unauthenticated",
    });
    expect(signedIn.status).toBe(200);
    expect(seen).toEqual({ kind: "user", userId: "u1", memberId: null, role: null });
  });

  // Each domain error maps to its status, with the message as detail and the specific code when it has one.
  it.each([
    [new NotFoundError("No such event."), 404, "Not Found", "not_found"],
    [new ForbiddenError("Admins only."), 403, "Forbidden", "forbidden"],
    [
      new ConflictError("A household already exists.", "household_exists"),
      409,
      "Conflict",
      "household_exists",
    ],
    [
      new ValidationFailedError("Ends before it starts."),
      422,
      "Unprocessable Content",
      "unprocessable",
    ],
  ])("maps %s to %i", async (error, status, title, code) => {
    const GET = defineRoute({
      method: "GET",
      auth: "public",
      handler: () => {
        throw error;
      },
    });

    const response = await GET(new Request("http://localhost/x"), params());

    expect(response.status).toBe(status);
    expect(await problem(response)).toEqual({
      type: "about:blank",
      title,
      status,
      detail: error.message,
      code,
    });
  });

  it("logs an unexpected error and answers a bare 500", async () => {
    const logged = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const GET = defineRoute({
      method: "GET",
      auth: "public",
      handler: () => {
        throw new Error("database password is hunter2");
      },
    });

    const response = await GET(new Request("http://localhost/api/v1/x?secret=1"), params());

    expect(response.status).toBe(500);
    expect(await problem(response)).toEqual({
      type: "about:blank",
      title: "Internal Server Error",
      status: 500,
      code: "internal",
    });
    expect(logged).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown, method: "GET", path: "/api/v1/x" },
      "Unhandled error in a route handler",
    );
  });

  // A closed tab stops the calls made for it, which throw its signal's reason: each would be a false error report.
  it("doesn't log a handler stopped because the browser left, but does log one that failed then", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const browser = new AbortController();
    const left = new Error("ResponseAborted");
    browser.abort(left);
    const request = new Request("http://localhost/api/v1/ping", { signal: browser.signal });
    const failing = (thrown: Error) =>
      defineRoute({ method: "GET", auth: "public", handler: () => Promise.reject(thrown) });
    await problem(await failing(left)(request, {}));
    expect(error).not.toHaveBeenCalled();
    await failing(new Error("boom"))(request, {});
    expect(error).toHaveBeenCalledTimes(1);
  });

  // An upload link's path is the capability itself, and a 500 there logged it whole (#1355).
  it("logs a 500's path as the route's pattern, never its values", async () => {
    const logged = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      handler: () => {
        throw new Error("disk full");
      },
    });
    const token = "Zm9vYmFyLXNlY3JldC10b2tlbi0xMjM0NTY3ODkw";

    const response = await POST(
      new Request(`http://localhost/api/v1/upload/${token}`, { method: "POST" }),
      params({ token }),
    );

    expect(response.status).toBe(500);
    expect(logged).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown, method: "POST", path: "/api/v1/upload/:token" },
      "Unhandled error in a route handler",
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain(token);
  });

  it("answers 405 for another method", async () => {
    const GET = defineRoute({ method: "GET", auth: "public", handler: () => ({}) });

    const response = await GET(new Request("http://localhost/x", { method: "POST" }), params());

    expect(response.status).toBe(405);
    expect(await problem(response)).toMatchObject({ code: "method_not_allowed" });
  });

  // Next.js answers HEAD with the GET handler and advertises it in OPTIONS, so refusing it was wrong (#1356).
  it("answers HEAD as a GET", async () => {
    const GET = defineRoute({ method: "GET", auth: "public", handler: () => ({ ok: true }) });

    const response = await GET(new Request("http://localhost/x", { method: "HEAD" }), params());

    expect(response.status).toBe(200);
  });

  // A public route buffered any body whole, so a crafted one could fill the web process's memory (#1356).
  it("answers 413 for a JSON body over a megabyte, declared or streamed, without the handler", async () => {
    const handler = vi.fn(() => ({}));
    const POST = defineRoute({
      method: "POST",
      auth: "public",
      body: z.object({ title: z.string() }),
      handler,
    });
    const big = JSON.stringify({ title: "x".repeat(2 * 1024 * 1024) });

    const declared = await POST(
      new Request("http://localhost/x", { method: "POST", body: big }),
      params(),
    );
    const streamed = await POST(
      new Request("http://localhost/x", {
        method: "POST",
        body: new Blob([big]).stream(),
        duplex: "half",
      } as RequestInit),
      params(),
    );
    const small = await POST(
      new Request("http://localhost/x", {
        method: "POST",
        body: JSON.stringify({ title: "Soup" }),
      }),
      params(),
    );

    expect(declared.status).toBe(413);
    expect(await problem(declared)).toMatchObject({ code: "body_too_large" });
    expect(streamed.status).toBe(413);
    expect(small.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("the origin check", () => {
  const POST = defineRoute({ method: "POST", auth: "public", handler: () => ({ ok: true }) });
  const GET = defineRoute({ method: "GET", auth: "public", handler: () => ({ ok: true }) });

  /**
   * Sends a POST with cookies and the given headers.
   *
   * @param headers - Origin or Sec-Fetch-Site headers.
   * @param url - The request URL; its origin is the server's own.
   * @returns The response.
   */
  function post(
    headers: Record<string, string>,
    url = "http://web:3000/api/v1/x",
  ): Promise<Response> {
    return POST(
      new Request(url, { method: "POST", headers: { cookie: "lantern.session=abc", ...headers } }),
      params(),
    );
  }

  it("accepts a mutation from the request's own origin", async () => {
    expect((await post({ origin: "http://web:3000" })).status).toBe(200);
  });

  it("accepts a mutation from APP_BASE_URL's origin, which the proxy serves", async () => {
    process.env.APP_BASE_URL = "https://lantern.example.com/";
    expect((await post({ origin: "https://lantern.example.com" })).status).toBe(200);
  });

  it("rejects a mutation with cookies from another origin, or an opaque one", async () => {
    process.env.APP_BASE_URL = "https://lantern.example.com";
    for (const origin of ["https://evil.example.com", "http://lantern.example.com", "null"]) {
      const response = await post({ origin });
      expect(response.status, origin).toBe(403);
      expect(await problem(response)).toMatchObject({ code: "forbidden" });
    }
  });

  // Browsers always send Origin on POST, but Sec-Fetch-Site is the backstop for one that doesn't.
  it("rejects a mutation with cookies and no Origin when the browser says it's cross-site or same-site", async () => {
    expect((await post({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post({ "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await post({ "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect((await post({ "sec-fetch-site": "none" })).status).toBe(200);
  });

  it("lets a mutation without cookies through: nothing to ride on, and curl sends neither header", async () => {
    const response = await POST(
      new Request("http://web:3000/x", {
        method: "POST",
        headers: { origin: "https://evil.example.com" },
      }),
      params(),
    );
    expect(response.status).toBe(200);
  });

  it("doesn't check reads", async () => {
    const response = await GET(
      new Request("http://web:3000/x", {
        headers: { cookie: "lantern.session=abc", origin: "https://evil.example.com" },
      }),
      params(),
    );
    expect(response.status).toBe(200);
  });
});
