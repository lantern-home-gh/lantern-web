// focus-handoff.test.ts: where the focus goes once the row holding it leaves a list: the row itself if it moved, the
// next row, the one before, a control at the same place or the last, and a disabled queue waited on.

import { describe, expect, it } from "vitest";
import { handoffTarget, LAST_CONTROL, type HandoffRow } from "./focus-handoff";

/**
 * A row whose controls are all enabled.
 *
 * @param key - The row's key.
 * @param controls - How many controls it has.
 * @returns The row.
 */
const row = (key: string, controls = 1): HandoffRow => ({
  key,
  enabled: Array.from({ length: controls }, () => true),
});

describe("handoffTarget", () => {
  // The bug this guards against (#1397): a chore checked off left the open ones and the focus fell to the page.
  it("follows a row that moved, as a chore checked off comes back under Done", () => {
    const now = [row("bins", 2), row("beds", 2), row("dishes", 2)];
    expect(handoffTarget(["bins", "dishes", "beds"], now, "dishes", 1)).toEqual({
      row: 2,
      control: 1,
      ready: true,
    });
  });

  it("hands the focus to the next row once its own has gone", () => {
    const now = [row("requested/a", 2), row("requested/c", 2), row("approved/d")];
    expect(
      handoffTarget(
        ["requested/a", "requested/b", "requested/c", "approved/d"],
        now,
        "requested/b",
        1,
      ),
    ).toEqual({ row: 1, control: 1, ready: true });
  });

  it("goes on to the rows after the next when the next has gone too", () => {
    const now = [row("a"), row("d")];
    expect(handoffTarget(["a", "b", "c", "d"], now, "b", 0)).toEqual({
      row: 1,
      control: 0,
      ready: true,
    });
  });

  it("goes back to the nearest row before when the last row left", () => {
    const now = [row("a"), row("b")];
    expect(handoffTarget(["a", "b", "c"], now, "c", 0)).toEqual({
      row: 1,
      control: 0,
      ready: true,
    });
  });

  it("gives nothing when no row is left, for the caller's heading", () => {
    expect(handoffTarget(["a"], [], "a", 0)).toBeNull();
  });

  it("doesn't offer a row that wasn't there before, such as an approved request under a key of its own", () => {
    expect(handoffTarget(["requested/a"], [row("approved/a")], "requested/a", 1)).toBeNull();
  });

  it("takes the row's last control when it has fewer than the one that had the focus", () => {
    // Approve was second; the next section's rows have only Mark as given.
    const now = [row("approved/d")];
    expect(handoffTarget(["requested/b", "approved/d"], now, "requested/b", 1)).toEqual({
      row: 0,
      control: 0,
      ready: true,
    });
  });

  it("takes the row's first enabled control when the one at the same place is disabled", () => {
    const now: HandoffRow[] = [{ key: "beds", enabled: [true, false] }];
    expect(handoffTarget(["bins", "beds"], now, "bins", 1)).toEqual({
      row: 0,
      control: 0,
      ready: true,
    });
  });

  it("passes over rows with no control or none enabled", () => {
    // A photo still processing has no button, and another member's chore a disabled check.
    const now: HandoffRow[] = [{ key: "b", enabled: [] }, { key: "c", enabled: [false] }, row("d")];
    expect(handoffTarget(["a", "b", "c", "d"], now, "a", 0)).toEqual({
      row: 2,
      control: 0,
      ready: true,
    });
  });

  // The queue disables every button while a decision is sent, so the next row's are disabled as the answered one goes.
  it("waits on the first row's control when every row's are disabled", () => {
    const now: HandoffRow[] = [
      { key: "a", enabled: [false, false] },
      { key: "c", enabled: [false, false] },
    ];
    expect(handoffTarget(["a", "b", "c"], now, "b", 1)).toEqual({
      row: 1,
      control: 1,
      ready: false,
    });
  });

  it("prefers an enabled row further on to a disabled one nearer", () => {
    const now: HandoffRow[] = [{ key: "c", enabled: [false] }, row("d")];
    expect(handoffTarget(["b", "c", "d"], now, "b", 0)).toEqual({
      row: 1,
      control: 0,
      ready: true,
    });
  });

  it("follows a moved row even when its key was on screen twice, as anyone's chore leaving one column for another", () => {
    // Done under whoever did it while it still leaves Anyone's column: the copy left is the one in Done.
    const now = [row("cats", 2), row("bins", 2)];
    expect(handoffTarget(["cats", "bins", "cats"], now, "cats", 1)).toEqual({
      row: 0,
      control: 1,
      ready: true,
    });
  });

  it("starts from the first control when the focused one wasn't found among the row's", () => {
    expect(handoffTarget(["a", "b"], [row("b", 2)], "a", -1)).toEqual({
      row: 0,
      control: 0,
      ready: true,
    });
  });

  // The bug this guards against (#1394): closing an item's editor dropped the focus on the page; it goes back to the
  // item's menu, the row's last control, whatever else the row has.
  it("takes the row's last control for focus back from a dialog opened from it", () => {
    expect(
      handoffTarget(["milk", "eggs"], [row("milk", 2), row("eggs", 2)], "milk", LAST_CONTROL),
    ).toEqual({ row: 0, control: 1, ready: true });
  });

  it("takes the first enabled control when the last is disabled", () => {
    const now: HandoffRow[] = [{ key: "milk", enabled: [true, true, false] }];
    expect(handoffTarget(["milk"], now, "milk", LAST_CONTROL)).toEqual({
      row: 0,
      control: 0,
      ready: true,
    });
  });

  // An item deleted elsewhere while its editor was open.
  it("goes on to the next row's last control when the row is gone", () => {
    expect(handoffTarget(["milk", "eggs"], [row("eggs", 2)], "milk", LAST_CONTROL)).toEqual({
      row: 0,
      control: 1,
      ready: true,
    });
  });
});
