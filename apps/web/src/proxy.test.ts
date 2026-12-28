// proxy.test.ts: which paths Next.js runs the proxy for: pages, but never the API, whose request bodies it would cut
// short at 10 MB, nor the build's static files.

import { describe, expect, it } from "vitest";
import { config } from "./proxy";

/**
 * Whether the proxy's matcher covers a path. Next.js reads the pattern with path-to-regexp; this one is a plain
 * regular expression too.
 *
 * @param pathname - The request's path.
 * @returns True when the proxy runs.
 */
const runsFor = (pathname: string) =>
  config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(pathname));

describe("the proxy's matcher", () => {
  it.each(["/", "/app", "/app/calendar", "/display", "/setup", "/login"])("covers %s", (path) => {
    expect(runsFor(path)).toBe(true);
  });

  it.each([
    "/api/v1/photos",
    "/api/v1/events",
    "/api/auth/sign-in/email",
    "/_next/static/chunk.js",
  ])("leaves %s alone", (path) => {
    expect(runsFor(path)).toBe(false);
  });
});
