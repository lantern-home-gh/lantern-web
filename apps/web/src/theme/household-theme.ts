// household-theme.ts: the household's default theme, accent, and hemisphere for the root layout, read on the server so
// the page paints in them from the first frame.

// `auto`, teal, and the north before setup or when the database can't be read.

import { getDb, getHousehold } from "@app/core";
import type { Accent, HouseholdTheme } from "@app/shared";
import { logger } from "@/server/logger";

/** What the root layout puts on `<html>` for the theme. */
export interface HouseholdLook {
  readonly theme: HouseholdTheme;
  readonly accent: Accent;
  /** Whether the household is south of the equator, which turns the seasonal theme half a year (THM-4). */
  readonly southern: boolean;
}

const DEFAULT_LOOK: HouseholdLook = { theme: "auto", accent: "teal", southern: false };

/**
 * The household's default theme, accent, and hemisphere.
 *
 * @returns The look; the defaults without a database or a household.
 */
export async function resolveHouseholdLook(): Promise<HouseholdLook> {
  if ((process.env.DATABASE_URL ?? "") === "") return DEFAULT_LOOK;
  try {
    const household = await getHousehold(getDb());
    if (household === null) return DEFAULT_LOOK;
    const { theme, accent } = household.settings;
    return { theme, accent, southern: (household.location?.lat ?? 0) < 0 };
  } catch (error) {
    logger.warn({ err: error }, "Could not read the household's theme; following the device");
    return DEFAULT_LOOK;
  }
}
