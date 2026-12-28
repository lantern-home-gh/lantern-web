// index.test.ts: unit tests for the database client factory; nothing here connects to a database.

import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, getDb, setDb } from "./index";

/** A database nothing here connects to: a client opens its first connection on its first query. */
const DATABASE_URL = "postgresql://nobody@localhost/unused";

/**
 * Loads db/index.ts a second time, as each of Next.js's bundles does.
 *
 * @returns A copy of the module with module variables of its own.
 */
async function loadAnotherCopy(): Promise<typeof import("./index")> {
  vi.resetModules();
  return import("./index");
}

describe("getDb", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    // The shared client outlives a test. Left there, it would hide a missing DATABASE_URL from the tests below.
    Reflect.deleteProperty(globalThis, Symbol.for("@app/core/db"));
  });

  // The built web server holds a copy of the module per bundle, and once opened a pool for each (#2062).
  it("gives every copy of the module the same client", async () => {
    vi.stubEnv("DATABASE_URL", DATABASE_URL);
    const other = await loadAnotherCopy();

    expect(other.getDb).not.toBe(getDb);
    expect(other.getDb() === getDb()).toBe(true);
  });

  it("returns the client another copy of the module was given", async () => {
    vi.stubEnv("DATABASE_URL", DATABASE_URL);
    const other = await loadAnotherCopy();
    const db = createDb(DATABASE_URL);

    setDb(db);

    expect(other.getDb() === db).toBe(true);
  });

  // Without this check Prisma would fail on the first query instead, far from the misconfiguration.
  it.each([undefined, ""])("fails fast, naming the variable, when DATABASE_URL is %j", (value) => {
    vi.stubEnv("DATABASE_URL", value);

    expect(() => getDb()).toThrow("DATABASE_URL is not set");
  });
});
