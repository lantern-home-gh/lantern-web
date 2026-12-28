// weather.ts: a made-up forecast for the E2E tests, served in place of Lantern's weather routes in the browser, so the
// screens show weather without the stack's worker ever asking Open-Meteo.

import type { BrowserContext } from "@playwright/test";

const HOUR = 3600 * 1000;

/** What the two weather routes answer. */
export interface WeatherAnswers {
  readonly current: object;
  readonly forecast: object;
}

/**
 * A forecast around a time: light rain at 9.4° then, 48 hours of light rain at 10° from its hour (an hour asked for
 * gets 17° and partly cloudy instead), and seven days from its day in London.
 *
 * @param now - The time the forecast is for.
 * @param special - An hour start with a forecast of its own, for an event's detail.
 * @returns The two routes' answers.
 */
export function forecastAround(now: Date, special?: Date): WeatherAnswers {
  const thisHour = Math.floor(now.getTime() / HOUR) * HOUR;
  const meta = { status: "ok", units: "metric", fetchedAt: now.toISOString(), stale: false };
  const hours = Array.from({ length: 48 }, (_, index) => {
    const at = new Date(thisHour + index * HOUR);
    const own = at.getTime() === special?.getTime();
    return {
      at: at.toISOString(),
      temperature: own ? 17 : 10,
      precipitationChance: own ? 20 : 50,
      code: own ? 2 : 61,
      isDay: true,
    };
  });
  const londonDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: londonDate.format(new Date(now.getTime() + index * 24 * HOUR)),
    code: index === 0 ? 61 : [3, 2, 0, 63, 71, 95][index - 1],
    high: 14 - index,
    low: 8 - index,
    precipitationChance: index === 0 ? 97 : 30,
    sunrise: null,
    sunset: null,
  }));
  return {
    current: {
      ...meta,
      current: {
        at: now.toISOString(),
        temperature: 9.4,
        apparentTemperature: 7,
        code: 61,
        isDay: true,
      },
      today: days[0],
    },
    forecast: { ...meta, hours, days },
  };
}

/** What the routes answer while weather is off. */
export const WEATHER_OFF: WeatherAnswers = {
  current: {
    status: "off",
    units: "metric",
    fetchedAt: null,
    stale: false,
    current: null,
    today: null,
  },
  forecast: { status: "off", units: "metric", fetchedAt: null, stale: false, hours: [], days: [] },
};

/**
 * Answers a context's requests for the weather routes.
 *
 * @param context - The browser context.
 * @param answers - What the routes answer.
 */
export async function serveWeather(
  context: BrowserContext,
  answers: WeatherAnswers,
): Promise<void> {
  await context.route("**/api/v1/weather/current", (route) =>
    route.fulfill({ json: answers.current }),
  );
  await context.route("**/api/v1/weather/forecast", (route) =>
    route.fulfill({ json: answers.forecast }),
  );
}
