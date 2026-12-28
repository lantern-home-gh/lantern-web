// scopes.test.ts: the key order, the UNTIL before a split (timed and all-day), and the rule each side of a split
// keeps, including a COUNT that shrinks by the occurrences left behind, counted only when there is one.

import { describe, expect, it, vi } from "vitest";
import {
  changedRuleAfterSplit,
  compareKeys,
  ruleAfterSplit,
  ruleEndingBefore,
  untilBefore,
} from "./scopes";

describe("scopes", () => {
  it("orders keys by time, not text", () => {
    expect(compareKeys("2031-03-31T08:00:00Z", "2031-03-24T09:00:00Z", false)).toBeGreaterThan(0);
    expect(compareKeys("2031-03-24T09:00:00Z", "2031-03-24T09:00:00Z", false)).toBe(0);
    expect(compareKeys("2031-04-01", "2031-04-02", true)).toBeLessThan(0);
  });

  it("ends a series one second (or one day) before the split", () => {
    expect(untilBefore("2031-04-07T08:00:00Z", false)).toBe("20310407T075959Z");
    expect(untilBefore("2031-01-01T00:00:00Z", false)).toBe(
      "20311231T235959Z".replace("2031", "2030"),
    );
    expect(untilBefore("2031-04-07", true)).toBe("20310406");
  });

  it("replaces COUNT or UNTIL with the new UNTIL on the old series", () => {
    expect(ruleEndingBefore("FREQ=WEEKLY;BYDAY=MO;COUNT=10", "2031-04-07T08:00:00Z", false)).toBe(
      "FREQ=WEEKLY;BYDAY=MO;UNTIL=20310407T075959Z",
    );
    expect(ruleEndingBefore("FREQ=DAILY;UNTIL=20311231", "2031-04-07", true)).toBe(
      "FREQ=DAILY;UNTIL=20310406",
    );
  });

  it("gives the new series the remaining COUNT and keeps other rules as they are", () => {
    expect(ruleAfterSplit("FREQ=WEEKLY;BYDAY=MO;COUNT=10", () => 3)).toBe(
      "FREQ=WEEKLY;BYDAY=MO;COUNT=7",
    );
    expect(ruleAfterSplit("FREQ=WEEKLY;BYDAY=MO;COUNT=2", () => 5)).toBe(
      "FREQ=WEEKLY;BYDAY=MO;COUNT=1",
    );
  });

  it("reduces a COUNT carried into a changed rule, and leaves a COUNT of the client's own", () => {
    // The editor rebuilds a changed repeat with the stored COUNT, which counts the whole series: kept as sent, a
    // ten-lesson series whose days change at lesson six would have fifteen.
    expect(
      changedRuleAfterSplit(
        "FREQ=WEEKLY;BYDAY=MO;COUNT=10",
        "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10",
        () => 5,
      ),
    ).toBe("FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5");
    expect(
      changedRuleAfterSplit(
        "FREQ=WEEKLY;BYDAY=MO;COUNT=10",
        "FREQ=WEEKLY;BYDAY=WE;COUNT=3",
        () => 5,
      ),
    ).toBe("FREQ=WEEKLY;BYDAY=WE;COUNT=3");
    expect(changedRuleAfterSplit("FREQ=WEEKLY;BYDAY=MO", "FREQ=DAILY;COUNT=4", () => 5)).toBe(
      "FREQ=DAILY;COUNT=4",
    );
    expect(changedRuleAfterSplit("FREQ=DAILY;COUNT=10", "FREQ=WEEKLY;BYDAY=FR", () => 5)).toBe(
      "FREQ=WEEKLY;BYDAY=FR",
    );
  });

  it("counts the occurrences before a split only for a rule with a COUNT", () => {
    // Issue #1336: counting walks from DTSTART, so a split of an old series without a COUNT spent a tenth of a
    // second in its transaction on a count the rule never used.
    const count = vi.fn(() => 3);

    expect(ruleAfterSplit("FREQ=DAILY;UNTIL=20311231T000000Z", count)).toBe(
      "FREQ=DAILY;UNTIL=20311231T000000Z",
    );
    expect(ruleAfterSplit("FREQ=DAILY", count)).toBe("FREQ=DAILY");
    expect(count).not.toHaveBeenCalled();
  });
});
