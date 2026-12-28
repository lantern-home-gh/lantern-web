// calendar-address.test.ts: an address from before Home, with the calendar's view in its query, goes on to the
// calendar; Home's own addresses, the member filter included, stay.

import { describe, expect, it } from "vitest";
import { movedCalendarAddress } from "./calendar-address";

describe("movedCalendarAddress", () => {
  it("DASH-1: sends the calendar's old addresses on, with their query", () => {
    expect(movedCalendarAddress("?date=2031-03-12&view=week", "/app/calendar")).toBe(
      "/app/calendar?date=2031-03-12&view=week",
    );
    expect(movedCalendarAddress("?view=day&split=1", "/display/calendar")).toBe(
      "/display/calendar?view=day&split=1",
    );
  });

  // A display's tabs all keep the member filter, so Home with one is Home's own address.
  it("DASH-1: leaves Home's own addresses alone, the member filter included", () => {
    expect(movedCalendarAddress("", "/app/calendar")).toBeNull();
    expect(movedCalendarAddress("?members=x", "/display/calendar")).toBeNull();
    expect(movedCalendarAddress("?offline-shell", "/app/calendar")).toBeNull();
  });
});
