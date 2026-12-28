// fetch.test.ts: fetching a calendar link with a fake fetch.

// Which addresses a link turns into (iCloud's caldav host becomes its calendars host), conditional requests and an
// unchanged body, the size and time limits, and the plain-language error codes.

import { describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../crypto";
import { FeedError, NO_PREVIOUS_FETCH, fetchFeed, feedUrlCandidates } from "./fetch";

const CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";

interface Call {
  readonly url: string;
  readonly headers: Record<string, string>;
}

/**
 * A fetch that answers from a function and remembers each request.
 *
 * @param answer - The response for a URL.
 * @returns The fake and its calls.
 */
function fakeFetch(answer: (url: string) => Response) {
  const calls: Call[] = [];
  const doFetch = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    return Promise.resolve(answer(url));
  }) as unknown as typeof fetch;
  return { doFetch, calls };
}

/**
 * The code a failing fetch throws.
 *
 * @param promise - The fetch.
 * @returns The FeedError's code.
 */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FeedError) return error.code;
    throw error;
  }
  throw new Error("It didn't fail.");
}

describe("feedUrlCandidates", () => {
  it("turns an iCloud webcal link into its calendars host first, and the link itself second", () => {
    expect(feedUrlCandidates("webcal://p47-caldav.icloud.com/published/2/MTIzNDU2Nzg5")).toEqual([
      "https://p47-calendars.icloud.com/published/2/MTIzNDU2Nzg5",
      "https://p47-caldav.icloud.com/published/2/MTIzNDU2Nzg5",
    ]);
  });

  it("serves webcal and webcals over https, and leaves http and https alone", () => {
    expect(feedUrlCandidates("webcals://example.org/family.ics")).toEqual([
      "https://example.org/family.ics",
    ]);
    expect(feedUrlCandidates(" http://nas.local:8080/cal.ics ")).toEqual([
      "http://nas.local:8080/cal.ics",
    ]);
  });

  it.each([
    "not a link",
    "ftp://example.org/cal.ics",
    "mailto:jo@example.com",
    "javascript:alert(1)",
  ])("refuses %j", (link) => {
    expect(() => feedUrlCandidates(link)).toThrow(FeedError);
  });
});

describe("fetchFeed", () => {
  it("moves on to the link as given when the calendars host answers 404, and returns the body and its hash", async () => {
    const { doFetch, calls } = fakeFetch((url) =>
      url.includes("-calendars.")
        ? new Response("", { status: 404 })
        : new Response(CALENDAR, { headers: { etag: '"v1"' } }),
    );
    const result = await fetchFeed(
      "webcal://p9-caldav.icloud.com/published/2/abc",
      NO_PREVIOUS_FETCH,
      {
        fetch: doFetch,
      },
    );
    expect(calls.map((call) => call.url)).toEqual([
      "https://p9-calendars.icloud.com/published/2/abc",
      "https://p9-caldav.icloud.com/published/2/abc",
    ]);
    expect(result).toEqual({
      changed: true,
      url: "https://p9-caldav.icloud.com/published/2/abc",
      etag: '"v1"',
      lastModified: null,
      body: CALENDAR,
      bodyHash: sha256Hex(CALENDAR),
    });
  });

  it("starts at the address that worked, sends its validators, and treats 304 as unchanged", async () => {
    const { doFetch, calls } = fakeFetch(() => new Response(null, { status: 304 }));
    const previous = {
      resolvedUrl: "https://p9-caldav.icloud.com/published/2/abc",
      etag: '"v1"',
      lastModified: "Fri, 16 Oct 2026 22:00:00 GMT",
      bodyHash: "old",
    };
    const result = await fetchFeed("webcal://p9-caldav.icloud.com/published/2/abc", previous, {
      fetch: doFetch,
    });
    expect(result.changed).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(previous.resolvedUrl);
    expect(calls[0]?.headers).toMatchObject({
      "If-None-Match": '"v1"',
      "If-Modified-Since": "Fri, 16 Oct 2026 22:00:00 GMT",
    });
  });

  // A 304 without Last-Modified dropped the stored one, so later syncs downloaded the whole feed (#1369).
  it("keeps the stored validators when a 304 doesn't repeat them", async () => {
    const { doFetch } = fakeFetch(() => new Response(null, { status: 304 }));
    const previous = {
      resolvedUrl: "https://example.com/cal.ics",
      etag: null,
      lastModified: "Fri, 16 Oct 2026 22:00:00 GMT",
      bodyHash: "old",
    };
    const result = await fetchFeed("https://example.com/cal.ics", previous, { fetch: doFetch });
    expect(result).toMatchObject({ changed: false, lastModified: "Fri, 16 Oct 2026 22:00:00 GMT" });
  });

  it("treats a body it has already imported as unchanged, as iCloud answers 200 to a conditional request", async () => {
    const { doFetch } = fakeFetch(() => new Response(CALENDAR));
    const result = await fetchFeed(
      "https://example.org/c.ics",
      { ...NO_PREVIOUS_FETCH, bodyHash: sha256Hex(CALENDAR) },
      { fetch: doFetch },
    );
    expect(result.changed).toBe(false);
  });

  it.each([
    [404, "not_found"],
    [410, "not_found"],
    [401, "forbidden"],
    [403, "forbidden"],
    [429, "rate_limited"],
    [500, "server_error"],
    [503, "server_error"],
  ])("answers %i with %s", async (status, code) => {
    const { doFetch } = fakeFetch(() => new Response("", { status }));
    expect(
      await codeOf(fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, { fetch: doFetch })),
    ).toBe(code);
  });

  it("refuses something that isn't a calendar, and anything over the size limit", async () => {
    const html = fakeFetch(() => new Response("<html>Sign in</html>"));
    expect(
      await codeOf(
        fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, { fetch: html.doFetch }),
      ),
    ).toBe("not_calendar");
    const declared = fakeFetch(
      () => new Response(CALENDAR, { headers: { "content-length": "999999" } }),
    );
    expect(
      await codeOf(
        fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, {
          fetch: declared.doFetch,
          maxBytes: 100,
        }),
      ),
    ).toBe("too_large");
    const streamed = fakeFetch(() => new Response(CALENDAR.repeat(20)));
    expect(
      await codeOf(
        fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, {
          fetch: streamed.doFetch,
          maxBytes: 100,
        }),
      ),
    ).toBe("too_large");
  });

  it("calls a timeout a timeout and anything else unreachable", async () => {
    const slow = vi.fn(() =>
      Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
    ) as unknown as typeof fetch;
    expect(
      await codeOf(fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, { fetch: slow })),
    ).toBe("timeout");
    const down = vi.fn(() =>
      Promise.reject(new TypeError("fetch failed")),
    ) as unknown as typeof fetch;
    expect(
      await codeOf(fetchFeed("https://example.org/c.ics", NO_PREVIOUS_FETCH, { fetch: down })),
    ).toBe("unreachable");
  });
});
