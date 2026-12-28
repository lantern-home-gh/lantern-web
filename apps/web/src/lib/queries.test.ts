// queries.test.ts: the members list's filter, where "everyone" once fell back to active members only.

import { describe, expect, it } from "vitest";
import { membersFilter } from "./queries";

describe("membersFilter", () => {
  // Settings → Family asked for everyone with `undefined`, which the default parameter turned into active members, so
  // a deactivated member vanished and couldn't be reactivated (#1390).
  it("MEM-1: leaves the filter out for everyone", () => {
    expect(membersFilter("all")).toBeUndefined();
  });

  it("MEM-1: keeps an explicit filter", () => {
    expect(membersFilter(true)).toBe(true);
    expect(membersFilter(false)).toBe(false);
  });
});
