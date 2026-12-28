// cors.test.ts: the CORS rules next.config.ts adds for the mobile app's origins.

import { describe, expect, it } from "vitest";
import { APP_ORIGINS, corsRules } from "./cors";

describe("corsRules", () => {
  const rules = corsRules();

  it("APP-6: answers each app origin with itself on /api/v1, never with *", () => {
    expect(rules).toHaveLength(APP_ORIGINS.length);
    for (const [index, origin] of APP_ORIGINS.entries()) {
      const rule = rules[index];
      expect(rule?.source).toBe("/api/v1/:path*");
      const allowed = rule?.headers.find((header) => header.key === "Access-Control-Allow-Origin");
      expect(allowed?.value).toBe(origin);
      // Next.js tests the value as a regular expression: it matches the origin and nothing longer or similar.
      const pattern = new RegExp(`^${rule?.has[0]?.value ?? ""}$`);
      expect(pattern.test(origin)).toBe(true);
      expect(pattern.test(`${origin}.evil.example`)).toBe(false);
      expect(pattern.test(origin.replace("//", "/x"))).toBe(false);
    }
  });

  it("allows no credentials, so a cross-origin request never uses the session cookie", () => {
    const keys = rules.flatMap((rule) => rule.headers.map((header) => header.key));
    expect(keys).not.toContain("Access-Control-Allow-Credentials");
    const headers = rules[0]?.headers.find(
      (header) => header.key === "Access-Control-Allow-Headers",
    );
    expect(headers?.value).toMatch(/Authorization/);
  });
});
