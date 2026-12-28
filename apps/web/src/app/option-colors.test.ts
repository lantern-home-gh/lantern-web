// option-colors.test.ts: a native select's options take the popover's opaque colours from the stylesheet, so the open
// list reads in every theme rather than drawing the field's light text on the browser's white list.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "globals.css"), "utf8");

describe("a native select's open list", () => {
  // #1795: in a dark theme the options inherited the field's light text and had no background, so the list was white
  // with near-invisible options. design-tokens.test.ts holds the text on the surface to 4.5:1 in every theme.
  it("gives every option and group the popover's background and text", () => {
    expect(css).toMatch(
      /option,\s*optgroup\s*\{\s*@apply bg-popover text-popover-foreground;\s*\}/,
    );
  });

  it("draws the popover as the theme's surface and text, the pair the contrast test holds", () => {
    expect(css).toContain("--popover: var(--surface);");
    expect(css).toContain("--popover-foreground: var(--text);");
  });
});
