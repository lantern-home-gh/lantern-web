// session-gate.test.ts: which pages the proxy sends to /login, and what counts as a session cookie.

import { describe, expect, it } from "vitest";
import { hasSessionCookie, pageNeedsSession } from "./session-gate";

describe("pageNeedsSession", () => {
  it("covers /app and its views, and nothing else", () => {
    expect(pageNeedsSession("/app")).toBe(true);
    expect(pageNeedsSession("/app/more/settings")).toBe(true);
    expect(pageNeedsSession("/application")).toBe(false);
    expect(pageNeedsSession("/")).toBe(false);
    expect(pageNeedsSession("/login")).toBe(false);
    expect(pageNeedsSession("/display")).toBe(false);
    expect(pageNeedsSession("/api/v1/me")).toBe(false);
  });
});

describe("hasSessionCookie", () => {
  it("finds the cookie under either name, among others", () => {
    expect(hasSessionCookie("theme=dark; lantern.session_token=abc.def")).toBe(true);
    expect(hasSessionCookie("__Secure-lantern.session_token=abc.def")).toBe(true);
    expect(hasSessionCookie(null)).toBe(false);
    expect(hasSessionCookie("theme=dark")).toBe(false);
    // A different cookie whose name merely contains the session cookie's name.
    expect(hasSessionCookie("x-lantern.session_token=1")).toBe(false);
  });
});
