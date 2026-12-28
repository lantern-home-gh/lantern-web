// logger.test.ts: the log level comes from APP_LOG_LEVEL, and a misspelled level fails loudly.

import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "./logger";

describe("createLogger", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("logs at info when APP_LOG_LEVEL is unset or empty", () => {
    vi.stubEnv("APP_LOG_LEVEL", "");

    expect(createLogger("test").level).toBe("info");
  });

  it("uses the level in APP_LOG_LEVEL", () => {
    vi.stubEnv("APP_LOG_LEVEL", "debug");

    expect(createLogger("test").level).toBe("debug");
  });

  // pino would otherwise throw a less helpful error, or a lowercase typo of a custom level could pass silently.
  it("rejects a level pino doesn't have, naming the variable", () => {
    vi.stubEnv("APP_LOG_LEVEL", "verbose");

    expect(() => createLogger("test")).toThrow("APP_LOG_LEVEL must be one of");
  });
});
