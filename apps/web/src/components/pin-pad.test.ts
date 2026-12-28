// pin-pad.test.ts: the PIN pad's status says how many digits are in, rendered on the server's renderer so no DOM is
// needed.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PinPad } from "./pin-pad";

/**
 * The pad's markup with some digits in.
 *
 * @param value - The digits entered.
 * @returns The rendered HTML.
 */
function render(value: string): string {
  return renderToStaticMarkup(
    createElement(PinPad, {
      value,
      onChange: () => undefined,
      onSubmit: () => undefined,
      labels: {
        entered: (count, max) => `${String(count)} of ${String(max)} digits`,
        submit: "Unlock",
        backspace: "Delete a digit",
      },
    }),
  );
}

describe("PinPad", () => {
  // The status held only hidden dots and a fixed label, so a digit typed was never announced (#1350).
  it("puts how many digits are in inside its status region, which changes as they're typed", () => {
    const status = /<div[^>]*role="status"[^>]*>(.*?)<\/div>/;
    expect(status.exec(render(""))?.[1]).toContain("0 of 6 digits");
    expect(status.exec(render("123"))?.[1]).toContain("3 of 6 digits");
  });

  // A live region with a name can be announced by its name rather than by what changed in it.
  it("gives the status region no name of its own", () => {
    const tag = /<div[^>]*role="status"[^>]*>/.exec(render("1"))?.[0] ?? "";
    expect(tag).not.toBe("");
    expect(tag).not.toContain("aria-label");
  });
});
