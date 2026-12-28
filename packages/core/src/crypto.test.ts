// crypto.test.ts: encryption round-trips and fails closed on a wrong key or a tampered value; derived keys differ per
// purpose; secret comparison is exact.

import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  deriveKey,
  encryptSecret,
  randomToken,
  SecretKeyMismatchError,
  secretsEqual,
  sha256Hex,
} from "./crypto";

const secret = "0123456789abcdef0123456789abcdef";

describe("deriveKey", () => {
  it("is deterministic per secret and purpose, and differs between purposes", () => {
    expect(deriveKey(secret, "a").equals(deriveKey(secret, "a"))).toBe(true);
    expect(deriveKey(secret, "a").equals(deriveKey(secret, "b"))).toBe(false);
    expect(deriveKey(secret, "a").equals(deriveKey(`${secret}x`, "a"))).toBe(false);
    expect(deriveKey(secret, "a")).toHaveLength(32);
  });

  it("refuses an empty secret", () => {
    expect(() => deriveKey("", "a")).toThrow(/APP_SECRET_KEY/);
  });
});

describe("encryptSecret and decryptSecret", () => {
  const key = deriveKey(secret, "test");

  it("round-trips, with a different ciphertext each time", () => {
    const first = encryptSecret(key, "the token");
    const second = encryptSecret(key, "the token");

    expect(first).not.toBe(second);
    expect(first).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(decryptSecret(key, first)).toBe("the token");
    expect(decryptSecret(key, second)).toBe("the token");
  });

  it("fails on another key, a tampered ciphertext, and a malformed value", () => {
    const encrypted = encryptSecret(key, "the token");
    const [version, iv, ciphertext, tag] = encrypted.split(".") as [string, string, string, string];
    const flipped = Buffer.from(ciphertext, "base64url");
    flipped[0] = (flipped[0] ?? 0) ^ 1;

    expect(() => decryptSecret(deriveKey(secret, "other"), encrypted)).toThrow(
      SecretKeyMismatchError,
    );
    expect(() =>
      decryptSecret(key, [version, iv, flipped.toString("base64url"), tag].join(".")),
    ).toThrow(SecretKeyMismatchError);
    // A malformed value isn't a key mismatch: nothing may be rotated over one.
    expect(() => decryptSecret(key, "v0.a.b.c")).not.toThrow(SecretKeyMismatchError);
    expect(() => decryptSecret(key, "v0.a.b.c")).toThrow(/malformed/);
    expect(() => decryptSecret(key, "not encrypted")).toThrow(/malformed/);
  });

  // #1942: a v1 value with four parts but a broken IV, tag, or alphabet was caught inside the decryption and reported
  // as a key mismatch, which callers replace a key over. It's malformed, so nothing may be replaced over it.
  it("calls a broken v1 value malformed, never a key mismatch", () => {
    const [version, iv, ciphertext, tag] = encryptSecret(key, "the token").split(".") as [
      string,
      string,
      string,
      string,
    ];
    const broken = [
      "v1.a.b.c",
      "v1...",
      [version, iv.slice(0, -2), ciphertext, tag].join("."),
      [version, iv, ciphertext, tag.slice(0, -1)].join("."),
      [version, iv, ciphertext, tag.slice(0, 6)].join("."),
      [version, iv, `${ciphertext}+`, tag].join("."),
    ];
    for (const value of broken) {
      expect(() => decryptSecret(key, value)).toThrow(/malformed/);
      expect(() => decryptSecret(key, value)).not.toThrow(SecretKeyMismatchError);
    }
  });
});

describe("hashing and comparison", () => {
  it("hashes to hex and compares exactly", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(secretsEqual("abc", "abc")).toBe(true);
    expect(secretsEqual("abc", "abd")).toBe(false);
    expect(secretsEqual("abc", "abcd")).toBe(false);
    expect(secretsEqual("", "")).toBe(true);
  });

  it("makes hex tokens of the asked size", () => {
    expect(randomToken()).toMatch(/^[0-9a-f]{64}$/);
    expect(randomToken(16)).toMatch(/^[0-9a-f]{32}$/);
    expect(randomToken()).not.toBe(randomToken());
  });
});
