// screen-report.test.ts: the screen size a display reports, which failures it tries again, and how long it waits.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import { deviceScreen, retryDelay, shouldRetryReport } from "./screen-report";

describe("deviceScreen", () => {
  it("PHO-2: reports device pixels, whatever the pixel ratio or zoom", () => {
    expect(deviceScreen({ width: 1920, height: 1080, pixelRatio: 1 })).toEqual({
      width: 1920,
      height: 1080,
    });
    // A 4K panel at 150% scaling, and a 1440p one zoomed to 110%, whose CSS size isn't a whole number of pixels.
    expect(deviceScreen({ width: 2560, height: 1440, pixelRatio: 1.5 })).toEqual({
      width: 3840,
      height: 2160,
    });
    expect(deviceScreen({ width: 2327.27, height: 1309.09, pixelRatio: 1.1 })).toEqual({
      width: 2560,
      height: 1440,
    });
  });
});

describe("retryDelay", () => {
  it("waits a second, doubling, and never more than five minutes", () => {
    expect([1, 2, 3, 4].map((failures) => retryDelay(failures))).toEqual([1000, 2000, 4000, 8000]);
    expect(retryDelay(20)).toBe(300_000);
  });
});

describe("shouldRetryReport", () => {
  /**
   * An answer the API gave.
   *
   * @param status - Its HTTP status.
   * @returns The error apiFetch throws for it.
   */
  const answer = (status: number) =>
    new ApiError({ type: "about:blank", title: "Failed", status, code: "unknown" });

  // The bug this guards against: a revoked display, or one whose size is refused, asking again every five minutes for
  // as long as it stays on, or a display that gives up because its network came up after it did.
  it("tries again after a network failure or a 5xx, and never after a 4xx or a response that doesn't parse", () => {
    expect(shouldRetryReport(new TypeError("Failed to fetch"))).toBe(true);
    expect([500, 502, 503].map((status) => shouldRetryReport(answer(status)))).toEqual([
      true,
      true,
      true,
    ]);
    expect([400, 401, 403, 404].map((status) => shouldRetryReport(answer(status)))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(shouldRetryReport(new SyntaxError("Unexpected token"))).toBe(false);
    expect(shouldRetryReport(new DOMException("Aborted", "AbortError"))).toBe(false);
  });
});
