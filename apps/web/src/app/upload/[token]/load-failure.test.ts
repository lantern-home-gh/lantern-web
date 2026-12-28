// load-failure.test.ts: the upload page reads its link as gone only for a 404, and offers another try otherwise.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import { loadFailure } from "./load-failure";

const problem = (status: number) =>
  new ApiError({ type: "about:blank", title: "Problem", status, code: "x" });

describe("loadFailure", () => {
  it("reads a 404 as the link gone", () => {
    expect(loadFailure(problem(404))).toBe("gone");
  });

  // Any failed read used to say the link didn't work any more, a 502 or a dropped connection too, with no way back (#1370).
  it("reads a 502, a 500, or a dropped connection as worth another try", () => {
    expect(loadFailure(problem(502))).toBe("unavailable");
    expect(loadFailure(problem(500))).toBe("unavailable");
    expect(loadFailure(new TypeError("Failed to fetch"))).toBe("unavailable");
  });
});
