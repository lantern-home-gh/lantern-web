// route.test.ts: the stream's check that its caller is still allowed in, with the browser demo's setting that turns it
// off, against a stub listener and resolver; route.int.test.ts covers the stream itself against the database.

import type { Principal } from "@app/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrincipalResolver } from "@/server/principal";
import { createStreamRoute } from "./route";

const user: Principal = { kind: "user", userId: "u1", memberId: "m1", role: "admin" };
const HOUR = 60 * 60_000;

beforeEach(() => {
  // Only the intervals: the wrapper's promises and the stream's body run as they would.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Opens a stream whose every check of the caller is counted.
 *
 * @param recheckMs - Between checks, or null for none.
 * @param signal - Aborts the request, closing the stream.
 * @returns How many times the caller has been resolved so far, the open included.
 */
async function openCounted(recheckMs: number | null, signal: AbortSignal): Promise<() => number> {
  let checks = 0;
  const resolver: PrincipalResolver = () => {
    checks += 1;
    return Promise.resolve(user);
  };
  const handler = createStreamRoute({
    listener: () => ({ subscribe: () => () => undefined }),
    resolvers: [resolver],
    heartbeatMs: HOUR,
    recheckMs,
    build: "abc1234",
  });
  const response = await handler(new Request("http://localhost:3000/api/v1/stream", { signal }), {
    params: Promise.resolve({}),
  });
  expect(response.status).toBe(200);
  return () => checks;
}

describe("the stream's recheck", () => {
  // The demo passes null: a check from a timer would query outside its request queue and could break a request's
  // transaction on PGlite's one session (#1380). The stream with an interval shows the fake clock is the one in use.
  it("SITE-6: never checks the caller again without an interval, and does with one", async () => {
    const abort = new AbortController();
    const checked = await openCounted(60_000, abort.signal);
    const unchecked = await openCounted(null, abort.signal);
    vi.advanceTimersByTime(HOUR);
    await vi.waitFor(() => {
      expect(checked()).toBe(61);
    });
    expect(unchecked()).toBe(1);
    abort.abort();
  });
});
