// refresh-weather.ts: keeps the weather forecast cached.

// Every minute, fetches Open-Meteo's forecast when one is due, every 30 minutes while it succeeds and later while it
// fails, and only while an admin has weather on (packages/core/src/weather/weather.ts).

import { getDb, refreshDueWeather } from "@app/core";
import type { JobDefinition } from "./job";

export const refreshWeatherJob: JobDefinition = {
  queue: "refresh-weather",
  // Every minute, so turning weather on or moving the household shows a forecast within a minute; a run with
  // nothing due reads two rows and sends nothing.
  cron: "* * * * *",
  /**
   * Refreshes the forecast if one is due.
   *
   * @param _data - Unused; the schedule sends nothing.
   * @param logger - The job's logger, for failed fetches.
   * Network calls: Open-Meteo's forecast endpoint, when due. Side effects: as {@link refreshDueWeather}.
   */
  async run(_data, logger) {
    const outcome = await refreshDueWeather(getDb(), { logger });
    if (outcome === "updated") logger.info("Refreshed the weather forecast");
  },
};
