// client.test.ts: apiFetch against a fake fetch: the request it builds, the response it decodes, and the ApiError it
// throws for each kind of failure.

import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { PROBLEM_CONTENT_TYPE, ApiError } from "../problem";
import { Temporal, instantSchema } from "../temporal";
import { apiFetch, setApiEndpoint } from "./client";

/**
 * A fetch that records its call and answers with the given response.
 *
 * @param response - What every call returns.
 * @returns The fake, with `mock.calls` for inspection.
 */
function fakeFetch(response: Response) {
  return vi.fn<typeof fetch>(() => Promise.resolve(response));
}

describe("apiFetch", () => {
  it("builds the URL under /api/v1 with the query, and decodes the response with the schema", async () => {
    const doFetch = fakeFetch(Response.json({ at: "2026-10-16T09:00:00Z" }));

    const result = await apiFetch(z.object({ at: instantSchema }), "/ping", {
      query: { echo: "hi", members: ["a", "b"], page: 2, skip: undefined },
      fetch: doFetch,
    });

    expect(result.at).toBeInstanceOf(Temporal.Instant);
    expect(result.at.toString()).toBe("2026-10-16T09:00:00Z");
    const [url, init] = doFetch.mock.calls[0] ?? [];
    expect(url).toBe("/api/v1/ping?echo=hi&members=a&members=b&page=2");
    expect(init).toMatchObject({ method: "GET", credentials: "same-origin" });
    expect(init?.body).toBeUndefined();
  });

  it("sends a JSON body with the content type, and a base URL when given", async () => {
    const doFetch = fakeFetch(Response.json({ id: "1" }, { status: 201 }));

    await apiFetch(z.object({ id: z.string() }), "/events", {
      method: "POST",
      body: { title: "Dentist" },
      baseUrl: "http://web:3000",
      fetch: doFetch,
    });

    const [url, init] = doFetch.mock.calls[0] ?? [];
    expect(url).toBe("http://web:3000/api/v1/events");
    expect(init?.body).toBe('{"title":"Dentist"}');
    expect(init?.headers).toMatchObject({
      "Content-Type": "application/json",
      Accept: `application/json, ${PROBLEM_CONTENT_TYPE}`,
    });
  });

  // The mobile app's bundle (APP-6) runs at the app's own origin: its requests go to the household's server with the
  // app token, and never with the page's cookies.
  it("APP-6: sends to the endpoint's server with its token and no cookies, until it's cleared", async () => {
    const doFetch = fakeFetch(Response.json({ id: "1" }));
    setApiEndpoint({ baseUrl: "https://lantern.example.com", token: () => "lantern_app_x" });
    try {
      await apiFetch(z.object({ id: z.string() }), "/me", { fetch: doFetch });
    } finally {
      setApiEndpoint(null);
    }
    const [url, init] = doFetch.mock.calls[0] ?? [];
    expect(url).toBe("https://lantern.example.com/api/v1/me");
    expect(init).toMatchObject({ credentials: "omit" });
    expect(init?.headers).toMatchObject({ Authorization: "Bearer lantern_app_x" });

    const after = fakeFetch(Response.json({ id: "1" }));
    await apiFetch(z.object({ id: z.string() }), "/me", { fetch: after });
    expect(after.mock.calls[0]?.[0]).toBe("/api/v1/me");
    expect(after.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Authorization");
  });

  // AI-2's file imports: the file goes as the body, with its own type, never through JSON.
  it("sends a file as it is, with its own content type", async () => {
    const doFetch = fakeFetch(Response.json({ id: "1" }, { status: 201 }));
    const file = new Blob(["%PDF-1.7"], { type: "application/pdf" });

    await apiFetch(z.object({ id: z.string() }), "/ai/imports/file", {
      method: "POST",
      file,
      fetch: doFetch,
    });

    const [, init] = doFetch.mock.calls[0] ?? [];
    expect(init?.body).toBe(file);
    expect(init?.headers).toMatchObject({ "Content-Type": "application/pdf" });
  });

  it("returns undefined for a 204", async () => {
    const doFetch = fakeFetch(new Response(null, { status: 204 }));

    await expect(
      apiFetch(z.undefined(), "/events/1", { method: "DELETE", fetch: doFetch }),
    ).resolves.toBeUndefined();
  });

  it("throws an ApiError carrying the problem the API answered with", async () => {
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      detail: "A household already exists.",
      code: "household_exists",
    };
    const doFetch = fakeFetch(
      new Response(JSON.stringify(problem), {
        status: 409,
        headers: { "Content-Type": PROBLEM_CONTENT_TYPE },
      }),
    );

    const error = await apiFetch(z.unknown(), "/setup", { method: "POST", fetch: doFetch }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem).toEqual(problem);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("household_exists");
    expect((error as ApiError).message).toBe("Conflict: A household already exists.");
  });

  // A proxy answering for a stopped server sends HTML, not a problem; the client still throws something useful.
  it("throws an ApiError built from the status when the error isn't problem+json", async () => {
    const doFetch = fakeFetch(
      new Response("<h1>Bad Gateway</h1>", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "Content-Type": "text/html" },
      }),
    );

    const error = await apiFetch(z.unknown(), "/ping", { fetch: doFetch }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem).toEqual({
      type: "about:blank",
      title: "Bad Gateway",
      status: 502,
      code: "unknown",
    });
  });

  it("throws when a successful response doesn't match the schema", async () => {
    const doFetch = fakeFetch(Response.json({ at: "not a date" }));

    await expect(
      apiFetch(z.object({ at: instantSchema }), "/ping", { fetch: doFetch }),
    ).rejects.toThrow(z.ZodError);
  });
});
