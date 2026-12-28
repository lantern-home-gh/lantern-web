// safe-area.test.ts: full-screen dialogs and the phone's bottom sheets keep clear of the status bar, notch, and home
// indicator the phone app draws under, and a new full-screen dialog can't leave them out.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { BOTTOM_SHEET_SAFE_AREA, fullScreenDialogClass } from "./safe-area";

const SRC = join(import.meta.dirname, "..");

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

describe("fullScreenDialogClass", () => {
  // #1790: the photo viewer's top row sat under the status bar in the phone app, which covered Hide.
  it("pads every side by its safe area, the top below the status bar as the top bar is", () => {
    for (const padding of [4, 5] as const) {
      const classes = fullScreenDialogClass(padding);
      expect(classes).toMatch(/pt-\[calc\([\d.]+rem\+env\(safe-area-inset-top\)\)\]/);
      for (const side of ["right", "bottom", "left"]) {
        expect(classes).toContain(`env(safe-area-inset-${side})`);
      }
      expect(classes).toContain("h-dvh");
    }
  });

  it("keeps the plain padding where there are no insets, as in a browser", () => {
    expect(fullScreenDialogClass(4).split(" ")).toContain("p-4");
    expect(fullScreenDialogClass(4)).toContain("max(1rem,env(safe-area-inset-bottom))");
    expect(fullScreenDialogClass(5).split(" ")).toContain("p-5");
    expect(fullScreenDialogClass(5)).toContain("max(1.25rem,env(safe-area-inset-left))");
  });
});

describe("full-screen dialogs in the source", () => {
  // A new full-screen dialog written out by hand would sit under the status bar again: they all use the helper.
  it("draws every full-screen dialog through fullScreenDialogClass", () => {
    const offenders = tsxFiles(SRC)
      .filter((file) => !file.startsWith("components/ui/"))
      .filter((file) => {
        const source = readFileSync(join(SRC, file), "utf8");
        return /<DialogContent[^>]*\bh-dvh\b/s.test(source);
      });
    expect(offenders).toEqual([]);
  });

  it("gives the phone's bottom sheet room for the home indicator", () => {
    const dialog = readFileSync(join(SRC, "components/responsive-dialog.tsx"), "utf8");
    expect(dialog).toContain("BOTTOM_SHEET_SAFE_AREA");
    expect(BOTTOM_SHEET_SAFE_AREA).toContain("env(safe-area-inset-bottom)");
  });
});
