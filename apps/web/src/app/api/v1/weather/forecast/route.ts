// route.ts: GET /api/v1/weather/forecast (SPEC Section 7): the hours from the current one and the days from today, for
// the forecast sheet and events. Read from the worker's cache; nothing here calls Open-Meteo.

import { getDb, getWeatherForecast } from "@app/core";
import type { WeatherForecastResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The forecast, or a status saying why there is none. Every signed-in member and every display may. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: (): Promise<WeatherForecastResponse> => getWeatherForecast(getDb()),
});
