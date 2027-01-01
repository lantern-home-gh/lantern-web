// plan-routes.test.ts: every route of what the free plan leaves out declares its plan feature, handler by
// handler, so a route added under one of these folders can't slip past the plan.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "app", "api", "v1");

/**
 * Every route folder under /api/v1, relative to it.
 *
 * @param dir - Where to look, /api/v1 itself at first.
 * @returns The folders holding a `route.ts`.
 */
function routeFolders(dir = ROOT): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFolders(path);
    return name === "route.ts" ? [relative(ROOT, dir)] : [];
  });
}

/**
 * The feature a route folder belongs to, by its place: AI (but its status, which every plan reads, saying off on
 * free), photos and Immich, linked households' albums and photos (but hearing that an album stopped being shared, which
 * every plan takes), and the budget.
 *
 * @param folder - The route's folder under /api/v1.
 * @returns Its feature, or null for one every plan has.
 */
function featureOf(folder: string): string | null {
  if (folder === "ai/status" || folder === "links/albums/remove") return null;
  const ai = /^(ai\/|meal-suggestions\/ideas$|recipes\/import-url\/ai$|settings\/ai$)/;
  if (ai.test(folder)) return "ai";
  if (/^budgets?(\/|$)/.test(folder)) return "budget";
  if (
    /^(albums$|photos(\/|$)|integrations\/immich|upload-links|uploads(\/|$)|upload\/|links\/albums|links\/media\/|links\/\[id\]\/albums\/)/.test(
      folder,
    )
  ) {
    return "photos";
  }
  return null;
}

describe("HOST-1: the left-out routes declare their plan", () => {
  it("gives each handler of every left-out route its feature, and no other route one", () => {
    const folders = routeFolders();
    expect(folders.filter((folder) => featureOf(folder) !== null).length).toBeGreaterThan(40);
    for (const folder of folders) {
      const source = readFileSync(join(ROOT, folder, "route.ts"), "utf8");
      const handlers = source.match(/^\s+method: "[A-Z]+",$/gm)?.length ?? 0;
      const feature = featureOf(folder);
      const declared = source.match(/^\s+plan: "[a-z]+",$/gm) ?? [];
      if (feature === null) {
        expect(declared, folder).toEqual([]);
      } else {
        expect(declared.length, folder).toBe(handlers);
        expect(new Set(declared.map((line) => line.trim())), folder).toEqual(
          new Set([`plan: "${feature}",`]),
        );
      }
    }
  });
});
