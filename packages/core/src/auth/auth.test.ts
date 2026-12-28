// auth.test.ts: the Better Auth options are built from the settings as SPEC Section 10 asks.

// No public sign-up, host-only cookies that are Secure under an HTTPS URL, the client address only through trusted
// proxies, rate limiting always on, telemetry off.

import { describe, expect, it } from "vitest";
import { authOptions } from "./auth";

const SECRET = "0123456789abcdef0123456789abcdef";

describe("authOptions", () => {
  it("configures accounts, cookies, rate limiting, and telemetry for a proxied HTTPS installation", () => {
    const options = authOptions({
      APP_BASE_URL: "https://lantern.example.com",
      APP_SECRET_KEY: SECRET,
      APP_TRUST_PROXY: "172.18.0.0/16, 10.0.0.1",
    });

    expect(options.baseURL).toBe("https://lantern.example.com/");
    expect(options.secret).toBe(SECRET);
    expect(options.emailAndPassword).toEqual({ enabled: true, disableSignUp: true });
    expect(options.rateLimit).toEqual({ enabled: true, storage: "memory" });
    expect(options.telemetry).toEqual({ enabled: false });
    expect(options.advanced?.cookiePrefix).toBe("lantern");
    expect(options.advanced?.useSecureCookies).toBe(true);
    expect(options.advanced?.crossSubDomainCookies).toBeUndefined();
    expect(options.advanced?.ipAddress).toEqual({
      ipAddressHeaders: ["x-forwarded-for"],
      trustedProxies: ["172.18.0.0/16", "10.0.0.1"],
    });
  });

  // A forwarded header from a client that reaches the app directly is forged at will, so without a trusted proxy
  // no header is read at all.
  it("reads no forwarded header when no proxy is trusted", () => {
    const options = authOptions({
      APP_BASE_URL: "https://lantern.example.com",
      APP_SECRET_KEY: SECRET,
    });

    expect(options.advanced?.ipAddress).toEqual({ ipAddressHeaders: [], trustedProxies: [] });
  });

  it("leaves cookies without Secure under an http URL, so the local stack can sign in", () => {
    const options = authOptions({ APP_BASE_URL: "http://localhost:3000", APP_SECRET_KEY: SECRET });

    expect(options.advanced?.useSecureCookies).toBe(false);
  });

  it("rejects a missing, unparsable, or non-http base URL", () => {
    expect(() => authOptions({ APP_SECRET_KEY: SECRET })).toThrow(/APP_BASE_URL/);
    expect(() =>
      authOptions({ APP_BASE_URL: "lantern.example.com", APP_SECRET_KEY: SECRET }),
    ).toThrow(/APP_BASE_URL/);
    expect(() =>
      authOptions({ APP_BASE_URL: "ftp://lantern.example.com", APP_SECRET_KEY: SECRET }),
    ).toThrow(/https:\/\/ or http:\/\//);
  });

  it("rejects a short or missing secret", () => {
    expect(() => authOptions({ APP_BASE_URL: "https://lantern.example.com" })).toThrow(
      /APP_SECRET_KEY/,
    );
    expect(() =>
      authOptions({ APP_BASE_URL: "https://lantern.example.com", APP_SECRET_KEY: "short" }),
    ).toThrow(/32 characters/);
  });
});
