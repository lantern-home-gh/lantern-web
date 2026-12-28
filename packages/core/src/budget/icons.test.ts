// icons.test.ts: the starter categories' icons, the emoji-to-icon map, and the migration that backfilled icons agree,
// so a household's old categories and a new one's starters show the same icons (#1721).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUDGET_ICONS, EMOJI_ICONS } from "@app/shared";
import { describe, expect, it } from "vitest";
import { STARTER_CATEGORIES } from "./starters";

const MIGRATION = join(
  import.meta.dirname,
  "..",
  "..",
  "prisma",
  "migrations",
  "20261110120000_budget_category_icons",
  "migration.sql",
);

describe("budget category icons", () => {
  it("gives every starter category the icon its emoji maps to", () => {
    for (const category of STARTER_CATEGORIES) {
      expect(EMOJI_ICONS[category.emoji], category.name).toBe(category.icon);
      expect(BUDGET_ICONS, category.name).toContain(category.icon);
    }
  });

  it("backfills each emoji in the migration as the map does", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const backfilled: Record<string, string> = {};
    for (const [, emoji = "", icon = ""] of sql.matchAll(/WHEN '([^']+)' THEN '([^']+)'/g)) {
      backfilled[emoji] = icon;
    }
    expect(backfilled).toEqual(EMOJI_ICONS);
  });
});
