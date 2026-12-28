// home-tab.int.test.ts: the display_home_tab migration moves displays whose home tab is the calendar to Home, and
// leaves every other setting alone. Only this test runs it against rows.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "../db";

const db = getDb();
const migrations = join(import.meta.dirname, "..", "..", "prisma", "migrations");

afterAll(async () => {
  await db.$disconnect();
});

/**
 * The migration's own SQL, found by its name's ending.
 *
 * @returns The statement.
 */
function move(): string {
  const folders = readdirSync(migrations).filter((name) => name.endsWith("_display_home_tab"));
  expect(folders).toHaveLength(1);
  return readFileSync(join(migrations, folders[0] ?? "", "migration.sql"), "utf8");
}

describe("the display_home_tab migration", () => {
  // Before Home, a stored calendar was the default as often as a choice, so it moves; any other choice stays.
  it("DASH-1: moves a display whose home tab is the calendar to Home, and leaves the others", async () => {
    const member = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
    const display = (name: string, settings: object) =>
      db.device.create({
        data: {
          name,
          pairedAt: new Date(),
          pairedByMemberId: member.id,
          tokenHash: name.padEnd(64, "0"),
          settings,
        },
      });
    const kitchen = await display("Kitchen", { homeTab: "calendar", fontScale: "large" });
    const hall = await display("Hall", { homeTab: "meals" });
    const landing = await display("Landing", {});
    await db.$executeRawUnsafe(move());
    const settings = async (id: string) =>
      (await db.device.findUniqueOrThrow({ where: { id } })).settings;
    expect(await settings(kitchen.id)).toEqual({ homeTab: "home", fontScale: "large" });
    expect(await settings(hall.id)).toEqual({ homeTab: "meals" });
    expect(await settings(landing.id)).toEqual({});
  });
});
