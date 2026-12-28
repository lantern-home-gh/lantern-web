// messages.test.ts: the times the worker sends read in the household's zone and on its 12- or 24-hour clock.

import { describe, expect, it } from "vitest";
import { workerTimeFormat } from "./messages";

// Epoch milliseconds, which a format takes (the worker has no @app/shared, so no Temporal, of its own).
const at = (text: string) => Date.parse(text);

describe("workerTimeFormat", () => {
  // Reminders were worded in the locale's own clock, ignoring the household's 12 or 24 hours.
  it("follows the household's clock and zone", () => {
    const intl = { locale: "en-GB", timeZone: "America/New_York" } as const;
    expect(
      workerTimeFormat({ ...intl, timeFormat: "h12" }).format(at("2031-03-12T23:30:00Z")),
    ).toBe("7:30 pm");
    expect(
      workerTimeFormat({ ...intl, timeFormat: "h24" }).format(at("2031-03-12T23:30:00Z")),
    ).toBe("19:30");
  });

  // Intl's own h24 counts 1 to 24, which would word a quarter past midnight as 24:15.
  it("words a 24-hour clock's midnight as 00", () => {
    const intl = { locale: "en-US", timeZone: "UTC", timeFormat: "h24" } as const;
    expect(workerTimeFormat(intl).format(at("2031-03-12T00:15:00Z"))).toBe("00:15");
  });
});
