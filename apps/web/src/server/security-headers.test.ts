// security-headers.test.ts: the headers every response carries, and the fetch-only Content-Security-Policy and the
// paths it goes on, as next.config.ts sets them.

import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { describe, expect, it } from "vitest";
import {
  CONTENT_SECURITY_POLICY,
  CONTENT_SECURITY_POLICY_SOURCE,
  SECURITY_HEADERS,
} from "./security-headers";

describe("SECURITY_HEADERS", () => {
  const value = (key: string) => SECURITY_HEADERS.find((header) => header.key === key)?.value;

  it("ASVS 3.4.1: HSTS for at least a year, and for this host only", () => {
    const hsts = value("Strict-Transport-Security") ?? "";
    expect(Number(/max-age=(\d+)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31_536_000);
    expect(hsts).not.toMatch(/includeSubDomains/i);
  });

  it("ASVS 3.2.1: no sniffing, no framing, and no referrer to other sites", () => {
    expect(value("X-Content-Type-Options")).toBe("nosniff");
    expect(value("X-Frame-Options")).toBe("DENY");
    expect(value("Referrer-Policy")).toBe("same-origin");
  });

  // Set for every path, a policy would sit beside the sandboxed file routes' own; it has a rule of its own instead.
  it("holds no Content-Security-Policy itself", () => {
    expect(value("Content-Security-Policy")).toBeUndefined();
  });
});

describe("CONTENT_SECURITY_POLICY", () => {
  // Fetch directives only (#1771): a default-src would close frames and workers, and script-src or style-src would need
  // Next.js's nonces.
  it("names only where images, fonts, and connections may come from", () => {
    expect(CONTENT_SECURITY_POLICY).toBe(
      "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'",
    );
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/default-src|script-src|style-src|frame/);
  });

  // Matched as next.config.ts's header rules are, with Next.js's own matcher and options (router-utils/filesystem).
  const applies = (path: string) =>
    getPathMatch(CONTENT_SECURITY_POLICY_SOURCE, { strict: true, removeUnnamedParams: true })(
      path,
    ) !== false;

  it("goes on every page, script, and file outside /api/", () => {
    for (const path of [
      "/",
      "/app",
      "/app/more/settings/household",
      "/display/calendar",
      "/upload/abc123",
      "/setup",
      "/dev/components",
      "/serwist/sw.js",
      "/_next/static/chunks/main.js",
      "/manifests/app.webmanifest",
      "/feeds/abc.ics",
      // A page whose name only starts like the API's folder still gets it.
      "/apiary",
    ]) {
      expect(applies(path), path).toBe(true);
    }
  });

  it("leaves the sandboxed file routes, and every other API answer, to send their own", () => {
    for (const path of [
      "/api/v1/media/0190f3a0-0000-7000-8000-000000000001.display.webp",
      "/api/v1/links/media/0190f3a0-0000-7000-8000-000000000001",
      "/api/v1/budget/entries/0190f3a0-0000-7000-8000-000000000001/receipt",
      "/api/v1/uploads/0190f3a0-0000-7000-8000-000000000001/file",
      "/api/v1/household",
      "/api/auth/get-session",
    ]) {
      expect(applies(path), path).toBe(false);
    }
  });
});
