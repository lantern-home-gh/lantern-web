// pin.test.ts: PIN hashes verify the right PIN only, differ per salt, and tolerate garbage in the stored column.

import { describe, expect, it } from "vitest";
import { hashPin, verifyPin } from "./pin";

describe("PIN hashing", () => {
  it("verifies the PIN it hashed and nothing else", async () => {
    const stored = await hashPin("1234");

    // The scheme, its parameters, a 16-byte salt, and a 32-byte hash, and nothing else, so no part of it is the PIN. Not
    // `not.toContain("1234")`: the base64url salt and hash are random and can hold those characters (#1808).
    const [scheme, n, r, p, salt, hash, ...rest] = stored.split("$");
    expect([scheme, n, r, p]).toEqual(["scrypt", "16384", "8", "1"]);
    expect(Buffer.from(salt ?? "", "base64url")).toHaveLength(16);
    expect(Buffer.from(hash ?? "", "base64url")).toHaveLength(32);
    expect(rest).toEqual([]);
    expect(await verifyPin("1234", stored)).toBe(true);
    expect(await verifyPin("1235", stored)).toBe(false);
    expect(await verifyPin("12345", stored)).toBe(false);
  });

  it("salts each hash", async () => {
    expect(await hashPin("1234")).not.toBe(await hashPin("1234"));
  });

  it("treats an unreadable stored value as a mismatch", async () => {
    expect(await verifyPin("1234", "")).toBe(false);
    expect(await verifyPin("1234", "bcrypt$whatever")).toBe(false);
  });
});
