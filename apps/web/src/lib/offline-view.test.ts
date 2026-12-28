// offline-view.test.ts: a day's or a week's read as a screen shows it: its own answer, loading while the server can be
// reached, the offline notice while it can't, and never the previous key's answer standing in.

import { describe, expect, it } from "vitest";
import { heldRead } from "./offline-view";

const isMonday = (data: { day: string }) => data.day === "monday";

describe("heldRead", () => {
  it("DSP-8: shows the answer for what was asked for, online or off", () => {
    const query = { data: { day: "monday" }, isPending: false, isFetching: true };
    expect(heldRead(query, isMonday, false)).toEqual({
      data: query.data,
      isPending: false,
      unavailableOffline: false,
    });
    expect(heldRead(query, isMonday, true).data).toBe(query.data);
  });

  // keepPreviousData puts the last key's answer in `data` while the next loads: online that is a moment's loading.
  it("DSP-8: online, another key's answer standing in reads as loading", () => {
    expect(
      heldRead({ data: { day: "sunday" }, isPending: false, isFetching: true }, isMonday, false),
    ).toEqual({ data: undefined, isPending: true, unavailableOffline: false });
  });

  // Offline the stand-in would never be replaced, so the screen says the day isn't saved here.
  it("DSP-8: offline, another key's answer or none at all reads as unavailable offline", () => {
    const unavailable = { data: undefined, isPending: false, unavailableOffline: true };
    expect(
      heldRead({ data: { day: "sunday" }, isPending: false, isFetching: false }, isMonday, true),
    ).toEqual(unavailable);
    expect(
      heldRead({ data: undefined, isPending: true, isFetching: false }, isMonday, true),
    ).toEqual(unavailable);
  });

  it("reads a failed read online as neither loading nor offline", () => {
    expect(
      heldRead({ data: undefined, isPending: false, isFetching: false }, isMonday, false),
    ).toEqual({ data: undefined, isPending: false, unavailableOffline: false });
  });
});
