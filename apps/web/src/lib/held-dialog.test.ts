// held-dialog.test.ts: a dialog stays through its exit, then goes, and one opened meanwhile starts afresh.

import { describe, expect, it } from "vitest";
import { dropDialog, holdDialog, type HeldDialog } from "./held-dialog";

const NONE: HeldDialog<string> = { dialog: null, leaving: false, turn: 0 };

describe("holdDialog", () => {
  // The bug this guards against (#2066): an editor taken off the page as it closed never played its exit.
  it("keeps the last dialog, leaving, once none is given, until its exit is over", () => {
    const open = holdDialog(NONE, "milk");
    expect(open).toEqual({ dialog: "milk", leaving: false, turn: 0 });
    const leaving = holdDialog(open, null);
    expect(leaving).toEqual({ dialog: "milk", leaving: true, turn: 0 });
    expect(holdDialog(leaving, null)).toBe(leaving);
    expect(dropDialog(leaving)).toEqual(NONE);
  });

  it("follows the dialog given while it's open, as the same one", () => {
    const open = holdDialog(NONE, "milk");
    expect(holdDialog(open, "milk")).toBe(open);
    expect(holdDialog(open, "oat milk")).toEqual({ dialog: "oat milk", leaving: false, turn: 0 });
  });

  // Kept as the same dialog, it would open with what was typed before Cancel.
  it("takes one given during an exit as a new dialog, even for the same record", () => {
    const leaving = holdDialog(holdDialog(NONE, "milk"), null);
    expect(holdDialog(leaving, "milk")).toEqual({ dialog: "milk", leaving: false, turn: 1 });
  });

  it("does nothing when an exit that was overtaken ends", () => {
    const again = holdDialog(holdDialog(holdDialog(NONE, "milk"), null), "eggs");
    expect(dropDialog(again)).toBe(again);
  });

  it("shows nothing when none was ever given", () => {
    expect(holdDialog(NONE, null)).toBe(NONE);
    expect(dropDialog(NONE)).toBe(NONE);
  });
});
