// column-tab.test.ts: the column a phone's Chores screen shows under its tabs, from the address and who's signed in.

import { describe, expect, it } from "vitest";
import { shownColumn } from "./column-tab";

const keys = ["alex", "maya", "sam", "anyone"];

describe("CHR-3: the column a phone shows", () => {
  it("starts on the signed-in member's own column, wherever it is", () => {
    expect(shownColumn(null, "sam", keys)).toBe("sam");
  });

  it("shows the column the address chose", () => {
    expect(shownColumn("anyone", "sam", keys)).toBe("anyone");
    expect(shownColumn("maya", "sam", keys)).toBe("maya");
  });

  // Anyone's tab goes on a day without anyone's chores, and a link can name someone deactivated since: the screen
  // falls back to the member's own rather than showing an empty tab.
  it("reads a choice no longer shown as no choice", () => {
    expect(shownColumn("anyone", "sam", ["alex", "maya", "sam"])).toBe("sam");
    expect(shownColumn("gone", "sam", keys)).toBe("sam");
  });

  it("starts on the first column without the member's own", () => {
    expect(shownColumn(null, "gone", keys)).toBe("alex");
    expect(shownColumn(null, undefined, keys)).toBe("alex");
    expect(shownColumn("gone", null, keys)).toBe("alex");
  });

  it("shows none while no column is", () => {
    expect(shownColumn("maya", "sam", [])).toBeUndefined();
  });
});
