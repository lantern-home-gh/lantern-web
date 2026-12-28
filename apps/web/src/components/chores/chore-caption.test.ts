// chore-caption.test.ts: a chore's check is described by the caption parts that tell its occurrences apart.

import { describe, expect, it } from "vitest";
import { captionIds, checkDescribedBy } from "./chore-caption";

describe("checkDescribedBy", () => {
  const ids = captionIds("c1");

  // A chore due at 7:30 and 18:00 had two checks both named "Feed the cats", with nothing to tell them apart (#1350).
  it("describes an open check by its due time", () => {
    expect(checkDescribedBy("c1", { done: false, time: "7:30 AM" })).toBe(ids.time);
  });

  it("describes an overdue check by its chip, then its time, in the order they show", () => {
    expect(checkDescribedBy("c1", { done: false, overdue: "Overdue · Tue", time: "7:30 AM" })).toBe(
      `${ids.overdue} ${ids.time}`,
    );
  });

  it("describes a done check by who did it, not the time it no longer shows", () => {
    expect(checkDescribedBy("c1", { done: true, time: "7:30 AM", doneBy: "Sam, 7:42" })).toBe(
      ids.doneBy,
    );
  });

  it("names no ids for parts the card doesn't show", () => {
    expect(checkDescribedBy("c1", { done: false })).toBeUndefined();
    expect(checkDescribedBy("c1", { done: false, time: null, overdue: null })).toBeUndefined();
    expect(checkDescribedBy("c1", { done: true, time: "7:30 AM" })).toBeUndefined();
  });

  it("keeps each card's ids its own", () => {
    expect(captionIds("a").time).not.toBe(captionIds("b").time);
  });
});
