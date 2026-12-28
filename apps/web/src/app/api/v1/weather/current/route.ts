// route.ts: GET /api/v1/weather/current (SPEC Section 7): the conditions now and today's high and low, for the header.
// Read from the worker's cache; nothing here calls Open-Meteo.

import { getCurrentWeather, getDb } from "@app/core";
import type { WeatherCurrentResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The current weather, or a status saying why there is none. Every signed-in member and every display may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: (): Promise<WeatherCurrentResponse> => getCurrentWeather(getDb()),
});
