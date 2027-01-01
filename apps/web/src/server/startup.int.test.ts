// startup.int.test.ts: what the web process does as it starts: stops over a storage bucket that's only partly set, and
// logs the setup token while setup is incomplete.

// It logs the generated token, or that APP_SETUP_TOKEN is in use, then nothing once setup is complete, and survives a
// database it can't reach.

import { createDb, getDb, type Logger } from "@app/core";
import { afterAll, describe, expect, it, vi } from "vitest";
import { announceSetupToken, checkSettings } from "./startup";

const env = { APP_SECRET_KEY: "0123456789abcdef0123456789abcdef" };

/**
 * A logger that records its calls.
 *
 * @returns The fake and its spies.
 */
function fakeLogger(): {
  log: Logger;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
} {
  const warn = vi.fn();
  const error = vi.fn();
  return { log: { warn, error } as unknown as Logger, warn, error };
}

afterAll(async () => {
  await getDb().$disconnect();
});

describe("checkSettings", () => {
  it("PHO-2: stops over a bucket that's partly set, in words that name the variables alone", () => {
    const fatal = vi.fn();
    const exit = vi.fn();
    const log = { fatal } as unknown as Logger;
    checkSettings(log, {}, exit);
    expect(exit).not.toHaveBeenCalled();
    checkSettings(log, { APP_S3_BUCKET: "photos", APP_S3_ACCESS_KEY_ID: "an-id" }, exit);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    const words = String(fatal.mock.calls[0]?.[0]);
    expect(words).toContain("APP_S3_ENDPOINT, APP_S3_SECRET_ACCESS_KEY");
    expect(words).not.toContain("an-id");
  });
});

describe("announceSetupToken", () => {
  it("logs the generated token at warn, the same one each start", async () => {
    const first = fakeLogger();
    const second = fakeLogger();

    await announceSetupToken(first.log, env);
    await announceSetupToken(second.log, env);

    const line = String(first.warn.mock.calls[0]?.[0]);
    expect(line).toMatch(/setup token: [0-9a-f]{64}$/);
    expect(second.warn.mock.calls[0]?.[0]).toBe(line);
    expect(first.error).not.toHaveBeenCalled();
  });

  it("points at APP_SETUP_TOKEN without printing it", async () => {
    const { log, warn } = fakeLogger();

    await announceSetupToken(log, { ...env, APP_SETUP_TOKEN: "operator-secret" });

    expect(String(warn.mock.calls[0]?.[0])).toContain("APP_SETUP_TOKEN");
    expect(String(warn.mock.calls[0]?.[0])).not.toContain("operator-secret");
  });

  it("logs an error and returns when the database can't be reached", async () => {
    const { log, warn, error } = fakeLogger();
    const unreachable = createDb("postgresql://app:app@127.0.0.1:1/nowhere?connect_timeout=1");

    await announceSetupToken(log, env, () => unreachable);

    expect(warn).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
    await unreachable.$disconnect();
  });

  it("logs nothing once setup has run", async () => {
    await getDb().household.create({ data: { name: "Done", timezone: "UTC" } });
    const { log, warn, error } = fakeLogger();

    await announceSetupToken(log, env);

    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
