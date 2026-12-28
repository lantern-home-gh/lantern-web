// fixed-layer.test.ts: the screens' fixed controls render outside the wrapper a pull to refresh moves, so a slow pull
// leaves the floating add buttons and the suggestion strip where they are.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { PULL_SHIFT_CLASS } from "../app/app/pull-refresh";

const SRC = join(import.meta.dirname, "..");

/**
 * Files outside the app's screen wrapper, so placed by the viewport whatever a pull does: each with why.
 */
const OUTSIDE_THE_WRAPPER: Readonly<Record<string, string>> = {
  "app/app/shell.tsx": "the shell itself, around the wrapper",
  "app/app/pull-refresh.tsx": "the indicator, a sibling of the frame",
  "app/app/demo-app.tsx": "the demo's splash, around the shell",
  "components/tab-bar.tsx": "the phone's bottom bar, beside the frame",
  "components/environment-banner.tsx": "the root layout's banner",
  "app/display": "the display's shell has no pull to refresh",
};

/**
 * Every .tsx file under a folder, relative to `src`.
 *
 * @param dir - Where to look.
 * @returns The files' paths.
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") ? [relative(SRC, path)] : [];
  });
}

/** A `fixed` class among a string's classes, such as `"fixed right-4"`, not `table-fixed`. */
const FIXED_CLASS = /["'`\s]fixed[\s"'`]/;

/**
 * A file's code without its comment lines, whose prose says "fixed" in other senses.
 *
 * @param source - The file.
 * @returns Its lines that aren't comments.
 */
function code(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("fixed controls and the pull's translate", () => {
  // #1789: a translate on the screen wrapper became the containing block of the screens' fixed controls, so the +
  // button moved with the content during a slow pull; every fixed control a screen renders goes through FixedLayer.
  it("renders every screen's fixed control through FixedLayer, outside the wrapper the pull moves", () => {
    const outside = Object.keys(OUTSIDE_THE_WRAPPER);
    const offenders = [...tsxFiles(join(SRC, "app")), ...tsxFiles(join(SRC, "components"))]
      .filter((file) => !file.startsWith("components/ui/") && !file.includes("/dev/"))
      .filter((file) => !outside.some((path) => file === path || file.startsWith(`${path}/`)))
      .filter((file) => {
        const source = readFileSync(join(SRC, file), "utf8");
        return FIXED_CLASS.test(code(source)) && !source.includes("<FixedLayer>");
      });
    expect(offenders).toEqual([]);
  });

  it("portals into the shell's layer, which sits outside the wrapper that takes the translate", () => {
    const shell = readFileSync(join(SRC, "app/app/shell.tsx"), "utf8");
    const wrapperEnd = shell.indexOf("</ScreenWrapper>");
    const layer = shell.indexOf("data-fixed-layer");
    expect(shell).toContain("PULL_SHIFT_CLASS,");
    expect(wrapperEnd).toBeGreaterThan(0);
    expect(layer).toBeGreaterThan(wrapperEnd);
    expect(PULL_SHIFT_CLASS).toContain("translate");
  });
});
