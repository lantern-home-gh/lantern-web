// memo.test.ts: what saving a transaction's memo in place sends: the text trimmed, an empty one clearing it, and nothing
// when it didn't change.

import { describe, expect, it } from "vitest";
import { MEMO_MAX, memoChange } from "./memo";

describe("memoChange", () => {
  // #1833: the memo edits in place on one's own transactions.
  it("BUD-3: sends the memo trimmed", () => {
    expect(memoChange(null, "  for the party  ")).toEqual({ note: "for the party" });
    expect(memoChange("old", "new")).toEqual({ note: "new" });
  });

  it("BUD-3: clears the memo when the field is left empty or blank", () => {
    expect(memoChange("for the party", "")).toEqual({ note: null });
    expect(memoChange("for the party", "   ")).toEqual({ note: null });
  });

  it("BUD-3: sends nothing for the memo it already has, or for no memo left empty", () => {
    expect(memoChange("for the party", " for the party ")).toBeNull();
    expect(memoChange(null, "")).toBeNull();
    expect(memoChange(null, "  ")).toBeNull();
  });

  it("keeps a memo within what a transaction holds", () => {
    expect(memoChange(null, "x".repeat(MEMO_MAX + 5))?.note).toHaveLength(MEMO_MAX);
  });
});
