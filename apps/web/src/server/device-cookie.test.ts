// device-cookie.test.ts: the device cookie is secure and host-only exactly when the app is served over HTTPS.

import { clearDeviceCookie, deviceCookie } from "@app/core";
import { describe, expect, it } from "vitest";
import { cookiesAreSecure } from "./device-cookie";

describe("device cookie", () => {
  it("adds __Host- and Secure over HTTPS only", () => {
    expect(cookiesAreSecure("https://lantern.example")).toBe(true);
    expect(cookiesAreSecure("http://localhost:3000")).toBe(false);
    expect(cookiesAreSecure(undefined)).toBe(false);
    expect(deviceCookie("abc", true)).toBe(
      "__Host-lantern.device=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000; Secure",
    );
    expect(deviceCookie("abc", false)).toBe(
      "lantern.device=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000",
    );
    expect(clearDeviceCookie(true)).toContain("Max-Age=0; Secure");
  });
});
