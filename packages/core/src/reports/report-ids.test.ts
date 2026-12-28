// report-ids.test.ts: a person's report id is stable within a household and unlike any other household's.

import { describe, expect, it } from "vitest";
import { reportPersonId } from "./report-ids";

const SECRET = "0123456789abcdef0123456789abcdef";
const OTHER = "fedcba9876543210fedcba9876543210";
const LOGIN = "user-0192f0e1";

describe("reportPersonId", () => {
  it("TEL-2: is the same for the same login under the same secret, and 64 hex characters", () => {
    expect(reportPersonId(LOGIN, SECRET)).toBe(reportPersonId(LOGIN, SECRET));
    expect(reportPersonId(LOGIN, SECRET)).toMatch(/^[0-9a-f]{64}$/u);
  });

  // Another install's secret differs, so the same person can't be matched across households.
  it("TEL-2: differs for another login and under another household's secret", () => {
    expect(reportPersonId(LOGIN, SECRET)).not.toBe(reportPersonId("user-0192f0e2", SECRET));
    expect(reportPersonId(LOGIN, SECRET)).not.toBe(reportPersonId(LOGIN, OTHER));
  });

  it("TEL-2: never contains the id it hashes, and refuses an empty secret", () => {
    expect(reportPersonId(LOGIN, SECRET)).not.toContain(LOGIN);
    expect(() => reportPersonId(LOGIN, "")).toThrow();
  });
});
