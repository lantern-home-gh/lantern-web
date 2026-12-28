// draft-error.test.ts: an editor's error as its draft changes: none before Save finds one, and once shown, the check
// run again, so a fixed field stops being marked wrong (#1403).

import { describe, expect, it } from "vitest";
import { recheckedError } from "./draft-error";

/** A draft for the test: a title and a target. */
interface Draft {
  readonly title: string;
  readonly target: number;
}

/**
 * A check like the editors': a title first, then a target from 1 up.
 *
 * @param draft - The draft.
 * @returns The first wrong field, or null.
 */
function check(draft: Draft): "title" | "target" | null {
  return draft.title.trim() === "" ? "title" : draft.target < 1 ? "target" : null;
}

describe("recheckedError", () => {
  it("marks nothing while nothing is shown, so a field isn't wrong as it's first filled in", () => {
    expect(recheckedError(null, { title: "", target: 0 }, check)).toBeNull();
  });

  // The bug: the mark set by Save stayed, with aria-invalid, after the title was typed.
  it("clears the mark once the field is put right", () => {
    expect(recheckedError("title", { title: "Bins out", target: 1 }, check)).toBeNull();
  });

  it("keeps the mark while the field is still wrong, and moves it to the next wrong field", () => {
    expect(recheckedError("title", { title: " ", target: 1 }, check)).toBe("title");
    expect(recheckedError("title", { title: "Read", target: 0 }, check)).toBe("target");
  });
});
