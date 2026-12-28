// collapse.test.ts: a collapsing panel's phases: it opens from closed or mid-close, closes from open or mid-open, and
// otherwise stays where it is.

import { describe, expect, it } from "vitest";
import { collapsePhase } from "./collapse";

describe("collapsePhase", () => {
  it("BUD-6: opens from closed, and from mid-close without waiting for it to unmount", () => {
    expect(collapsePhase("closed", true)).toBe("opening");
    expect(collapsePhase("closing", true)).toBe("opening");
  });

  it("BUD-6: closes from open, and from mid-open", () => {
    expect(collapsePhase("open", false)).toBe("closing");
    expect(collapsePhase("opening", false)).toBe("closing");
  });

  it("BUD-6: stays where it is when asked for what it's already doing", () => {
    expect(collapsePhase("open", true)).toBe("open");
    expect(collapsePhase("opening", true)).toBe("opening");
    expect(collapsePhase("closed", false)).toBe("closed");
    expect(collapsePhase("closing", false)).toBe("closing");
  });
});
