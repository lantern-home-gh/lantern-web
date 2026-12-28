// route.ts: GET /api/v1/holidays/countries: the countries Lantern has holidays for, named in the household's language,
// for the holiday calendar picker. Offline: the list comes from date-holidays.

import { getDb, listHolidayCountries } from "@app/core";
import type { HolidayPlace } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The countries, sorted by name. Anyone in the household may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<HolidayPlace[]> => listHolidayCountries(getDb(), principal),
});
