// household.ts: the locale and time zone every request is formatted in. They come from the household once setup
// exists; until then, English and UTC.

import { getDb, getHouseholdIntl, type HouseholdIntl } from "@app/core";
import { logger } from "@/server/logger";

export type { HouseholdIntl };

/**
 * The household's locale and time zone.
 *
 * @returns The household's settings, or English and UTC before setup, at build time (no database), or when the
 *   database can't be read, so a page still renders and reports its own error if it has one.
 */
export async function resolveHouseholdIntl(): Promise<HouseholdIntl> {
  const fallback: HouseholdIntl = { locale: "en", timeZone: "UTC", timeFormat: "h12" };
  if ((process.env.DATABASE_URL ?? "") === "") return fallback;
  try {
    return await getHouseholdIntl(getDb());
  } catch (error) {
    logger.warn(
      { err: error },
      "Could not read the household's locale; formatting in English and UTC",
    );
    return fallback;
  }
}
