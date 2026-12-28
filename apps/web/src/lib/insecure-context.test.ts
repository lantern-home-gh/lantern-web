// insecure-context.test.ts: the HTTPS notice applies to plain HTTP anywhere but this machine, and closes for the rest
// of the page once acknowledged.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgeInsecureContext,
  isInsecureContext,
  shouldShowInsecureContextNotice,
  subscribeInsecureContext,
} from "./insecure-context";

describe("isInsecureContext", () => {
  it("is false over HTTPS and on localhost over HTTP", () => {
    expect(isInsecureContext({ protocol: "https:", hostname: "lantern.example.com" })).toBe(false);
    for (const hostname of ["localhost", "LocalHost", "127.0.0.1", "[::1]", "app.localhost"]) {
      expect(isInsecureContext({ protocol: "http:", hostname }), hostname).toBe(false);
    }
  });

  it("is true over HTTP from any other host, including LAN addresses and container names", () => {
    for (const hostname of ["lantern.lan", "192.168.1.20", "web", "lantern.example.com"]) {
      expect(isInsecureContext({ protocol: "http:", hostname }), hostname).toBe(true);
    }
  });
});

describe("acknowledgeInsecureContext", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // With storage blocked, the notice's check used to answer true after "Continue anyway" for the rest of the page,
  // which would hold the welcome back for good (docs/decisions/1317-onboarding.md).
  it("closes the notice for the rest of the page even when storage refuses the write", () => {
    const blocked = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    vi.stubGlobal("window", {
      location: { protocol: "http:", hostname: "lantern.lan" },
      get localStorage(): Storage {
        return blocked();
      },
    });
    const listener = vi.fn();
    const unsubscribe = subscribeInsecureContext(listener);

    expect(shouldShowInsecureContextNotice()).toBe(true);
    expect(() => {
      acknowledgeInsecureContext();
    }).not.toThrow();
    expect(listener).toHaveBeenCalledOnce();
    expect(shouldShowInsecureContextNotice()).toBe(false);
    unsubscribe();
  });
});
