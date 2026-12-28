// database-down.int.test.ts: GET /readyz when the database can't be reached: not ready, with no error details in the
// public response.

import { afterAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

// Nothing listens on port 1, so connections are refused at once. The client reads DATABASE_URL on first use, which is
// after this line.
process.env.DATABASE_URL = "postgresql://app:app@127.0.0.1:1/unreachable";

// The check logs the connection error through the logger; keep it out of the test output, and check it was logged.
const { logged } = vi.hoisted(() => ({ logged: vi.fn() }));
vi.mock("../../../../../packages/core/src/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../packages/core/src/logger")>();
  return {
    ...actual,
    createLogger: (name: string) => {
      const logger = actual.createSilentLogger();
      return name === "health" ? Object.assign(logger, { error: logged }) : logger;
    },
  };
});

afterAll(() => {
  logged.mockReset();
});

describe("GET /readyz with the database down", () => {
  it("is not ready, and says only that the database is unreachable", async () => {
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      ready: false,
      database: "unreachable",
      migrations: "unknown",
      pendingMigrations: [],
    });
    expect(logged).toHaveBeenCalledOnce();
  });
});
