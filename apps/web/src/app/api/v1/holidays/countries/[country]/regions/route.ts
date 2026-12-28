// route.ts: GET /api/v1/holidays/countries/:country/regions: a country's regions with their own holidays (states,
// provinces, nations), named in the household's language, for the holiday calendar picker.

import { getDb, listHolidayRegions } from "@app/core";
import type { HolidayPlace } from "@app/shared";
import * as z from "zod";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  country: string;
}

const paramsSchema = z.object({ country: z.string().regex(/^[A-Za-z]{2}$/) });

/** The regions, sorted by name; empty for a country without any. 422 `unknown_country`. Anyone in the household. */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: paramsSchema,
  handler: ({ principal, params }): Promise<HolidayPlace[]> =>
    listHolidayRegions(getDb(), principal, params.country.toUpperCase()),
});
