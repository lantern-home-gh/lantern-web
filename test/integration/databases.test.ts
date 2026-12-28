// databases.test.ts: covers the integration harness's database names and URLs, which decide what teardown may drop.

import { afterEach, describe, expect, it, vi } from "vitest";
import { adminUrl, databaseUrl, workerDatabase } from "./databases.ts";

describe("integration test databases", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("names each worker's database after its pool ID, under the prefix teardown drops", () => {
    expect(workerDatabase("3")).toBe("app_test_3");
  });

  // The name is interpolated into CREATE and DROP DATABASE, so only digits may reach it.
  it.each([undefined, "", "1; DROP DATABASE app", "x"])("rejects the pool ID %j", (poolId) => {
    expect(() => workerDatabase(poolId)).toThrow("VITEST_POOL_ID");
  });

  it("switches only the database name, keeping credentials and options", () => {
    const server = new URL("postgresql://app:secret@db:5432/postgres?sslmode=disable");

    expect(databaseUrl(server, "app_test_1")).toBe(
      "postgresql://app:secret@db:5432/app_test_1?sslmode=disable",
    );
  });

  it("explains how to get a database when TEST_DATABASE_URL is unset", () => {
    vi.stubEnv("TEST_DATABASE_URL", undefined);

    expect(() => adminUrl()).toThrow("scripts/check-in-docker.sh");
  });
});
