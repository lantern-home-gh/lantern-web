// recipes.test.ts: a recipe's link: tracking parameters and the fragment removed, everything else kept; and the host
// shown beside it, without `www.` and never with a port.

import { describe, expect, it } from "vitest";
import { normalizeSourceUrl, sourceHostOf } from "./recipes";

describe("normalizeSourceUrl", () => {
  it("removes utm_*, fbclid, gclid, mc_*, and the fragment, keeping the rest", () => {
    expect(
      normalizeSourceUrl(
        "https://example.com/soup?utm_source=x&UTM_Medium=y&fbclid=a&gclid=b&mc_cid=c&mc_eid=d&page=2&ref=home#comments",
      ),
    ).toBe("https://example.com/soup?page=2&ref=home");
    expect(normalizeSourceUrl("https://example.com/soup?utm_source=x")).toBe(
      "https://example.com/soup",
    );
    expect(normalizeSourceUrl("http://example.com/a/b")).toBe("http://example.com/a/b");
  });
});

describe("sourceHostOf", () => {
  it.each([
    ["https://www.example.com/a", "example.com"],
    ["http://test:43123/x", "test"],
    ["https://WWW.Example.com/", "example.com"],
    ["https://recipes.example.co.uk/x", "recipes.example.co.uk"],
    [null, null],
    ["not a link", null],
  ])("gives %j as %j", (url, host) => {
    expect(sourceHostOf(url)).toBe(host);
  });
});
