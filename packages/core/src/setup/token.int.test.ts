// token.int.test.ts: the generated setup token is created once, survives restarts, is checked by hash, gives way to
// APP_SETUP_TOKEN, and refuses to decrypt under another secret.

import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ensureSetupToken, setupTokenSource, verifySetupToken } from "./token";

const db = getDb();
const env = { APP_SECRET_KEY: "0123456789abcdef0123456789abcdef" };

afterAll(async () => {
  await db.$disconnect();
});

describe("generated setup token", () => {
  it("is generated once, stored hashed and encrypted, and returned again on the next start", async () => {
    const first = await ensureSetupToken(db, env);
    const second = await ensureSetupToken(db, env);

    expect(first).toEqual({
      token: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      source: "log",
    });
    expect(second).toEqual(first);
    const row = await db.setupToken.findUniqueOrThrow({ where: { singleton: true } });
    expect(row.tokenHash).not.toContain(first?.token);
    expect(row.tokenEncrypted).not.toContain(first?.token);
    expect(await db.setupToken.count()).toBe(1);
  });

  it("verifies the token and nothing close to it", async () => {
    const { token } = (await ensureSetupToken(db, env)) ?? { token: "" };

    expect(await verifySetupToken(db, env, token)).toBe(true);
    expect(await verifySetupToken(db, env, token.slice(0, -1))).toBe(false);
    expect(await verifySetupToken(db, env, `${token} `)).toBe(false);
    expect(await verifySetupToken(db, env, "")).toBe(false);
  });

  // A changed APP_SECRET_KEY can't decrypt the stored token. Failing loudly beats silently generating a second token
  // that disagrees with the one the CLI would print.
  it("fails to read the stored token under another secret", async () => {
    await ensureSetupToken(db, env);

    await expect(
      ensureSetupToken(db, { APP_SECRET_KEY: "another secret entirely, 32 chars!" }),
    ).rejects.toThrow(/this key/);
  });
});

describe("APP_SETUP_TOKEN", () => {
  const configured = { ...env, APP_SETUP_TOKEN: "operator-token" };

  it("is used as is, without storing anything, and an empty value means generate", async () => {
    expect(setupTokenSource(configured)).toBe("env");
    expect(setupTokenSource(env)).toBe("log");
    expect(setupTokenSource({ ...env, APP_SETUP_TOKEN: "  " })).toBe("log");
    expect(await ensureSetupToken(db, configured)).toEqual({
      token: "operator-token",
      source: "env",
    });
    expect(await verifySetupToken(db, configured, "operator-token")).toBe(true);
    expect(await verifySetupToken(db, configured, "operator-token!")).toBe(false);
  });

  it("wins over a stored generated token", async () => {
    const generated = (await ensureSetupToken(db, env)) ?? { token: "" };

    expect(await verifySetupToken(db, configured, generated.token)).toBe(false);
    expect(await verifySetupToken(db, configured, "operator-token")).toBe(true);
  });
});

describe("after setup", () => {
  it("there is no token to ensure", async () => {
    await db.household.create({ data: { name: "Done", timezone: "UTC" } });

    expect(await ensureSetupToken(db, env)).toBeNull();
    expect(await ensureSetupToken(db, { ...env, APP_SETUP_TOKEN: "x" })).toBeNull();
  });
});
