// weather.int.test.ts: the weather cache against a real database, with recorded Open-Meteo answers in place of the
// network: nothing is fetched while weather is off, and turning it off forgets the forecast.

// A fetch is due every 30 minutes and backs off while failing; reads take the conditions from the current hour once the
// sample is old, go stale after 3 hours and away after a day; and moving the household or changing its units refetches
// at once.

import { readFileSync } from "node:fs";
import { Temporal, type ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangeListener } from "../changes/listener";
import { getDb } from "../db";
import { createLogger } from "../logger";
import { getCurrentWeather, getWeatherForecast, refreshDueWeather } from "./weather";

const db = getDb();
const BRISTOL = readFileSync(
  new URL("../integrations/open-meteo/fixtures/forecast-bristol.json", import.meta.url),
  "utf8",
);
const notices: ChangeNotice[] = [];
let listener: ChangeListener;

/** What the fake Open-Meteo answers next; `null` fails the request as a network error would. */
let answer: { status: number; body: string } | null = { status: 200, body: BRISTOL };
const fake = vi.fn<typeof fetch>(() =>
  answer === null
    ? Promise.reject(new TypeError("fetch failed"))
    : Promise.resolve(new Response(answer.body, { status: answer.status })),
);

// The recorded forecast starts at midnight on 19 October 2026 in London.
const fetchedAt = Temporal.Instant.from("2026-10-20T12:00:00Z");
const refresh = (now: Temporal.Instant) => refreshDueWeather(db, { fetch: fake, now });
const setHousehold = (data: {
  settings?: object;
  lat?: number | null;
  units?: "metric" | "imperial";
}) => db.household.updateMany({ data });

beforeAll(async () => {
  await db.household.create({
    data: {
      name: "The Okafors",
      timezone: "Europe/London",
      lat: 51.4545,
      lon: -2.5879,
      locationLabel: "Bristol, England, United Kingdom",
    },
  });
  listener = new ChangeListener({
    connectionString: process.env.DATABASE_URL ?? "",
    logger: createLogger("weather-test"),
  });
  listener.subscribe({ onChange: (notice) => notices.push(notice), onReset: () => undefined });
  await listener.start();
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

beforeEach(() => {
  fake.mockClear();
  answer = { status: 200, body: BRISTOL };
});

describe("refreshDueWeather", () => {
  it("fetches nothing while weather is off", async () => {
    expect(await refresh(fetchedAt)).toBe("off");
    expect(fake).not.toHaveBeenCalled();
    expect(await getCurrentWeather(db, fetchedAt)).toMatchObject({ status: "off", current: null });
  });

  it("fetches when turned on, then every 30 minutes, with a notice each time", async () => {
    await setHousehold({ settings: { weather: true } });
    expect(await getCurrentWeather(db, fetchedAt)).toMatchObject({ status: "unavailable" });
    const before = notices.length;
    expect(await refresh(fetchedAt)).toBe("updated");
    expect(fake).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(notices.slice(before)).toContainEqual({ entities: ["weather"] });
    });
    expect(await refresh(fetchedAt.add({ minutes: 29 }))).toBe("not_due");
    expect(fake).toHaveBeenCalledTimes(1);
    expect(await refresh(fetchedAt.add({ minutes: 30 }))).toBe("updated");
    expect(fake).toHaveBeenCalledTimes(2);
    // Back to the first fetch's time, so the reads below have a known age.
    await db.weatherForecast.updateMany({
      data: {
        fetchedAt: new Date(fetchedAt.epochMilliseconds),
        nextAttemptAt: new Date(fetchedAt.add({ minutes: 30 }).epochMilliseconds),
      },
    });
  });
});

describe("reading the weather", () => {
  // The sample in the recording is from 01:45 UTC on the 19th, so on the 20th "now" is that hour's forecast.
  it("takes the conditions now from the current hour once the sample is over an hour old", async () => {
    const now = Temporal.Instant.from("2026-10-20T14:20:00Z");
    const weather = await getCurrentWeather(db, now);
    expect(weather).toMatchObject({ status: "ok", units: "metric", fetchedAt, stale: false });
    expect(weather.current).toEqual({
      at: Temporal.Instant.from("2026-10-20T14:00:00Z"),
      temperature: 13,
      apparentTemperature: null,
      code: 0,
      isDay: true,
    });
    expect([weather.today?.date.toString(), weather.today?.high]).toEqual(["2026-10-20", 13.4]);
    const forecast = await getWeatherForecast(db, now);
    expect(forecast.hours[0]?.at).toEqual(Temporal.Instant.from("2026-10-20T14:00:00Z"));
    expect(forecast.days.map((day) => day.date.toString())).toEqual([
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-24",
      "2026-10-25",
    ]);
  });

  // Today is the household's: at 23:30 UTC on the 20th it is already the 21st in London (BST).
  it("starts the days at the household's midnight", async () => {
    const lateEvening = Temporal.Instant.from("2026-10-20T23:30:00Z");
    expect((await getCurrentWeather(db, lateEvening)).today?.date.toString()).toBe("2026-10-21");
  });

  it("is stale after 3 hours and gone after a day", async () => {
    expect(await getCurrentWeather(db, fetchedAt.add({ hours: 4 }))).toMatchObject({
      status: "ok",
      stale: true,
    });
    expect(await getWeatherForecast(db, fetchedAt.add({ hours: 25 }))).toEqual({
      status: "unavailable",
      units: "metric",
      fetchedAt,
      stale: false,
      hours: [],
      days: [],
    });
  });
});

describe("failures and changes", () => {
  it("backs off while failing and keeps the forecast it has", async () => {
    answer = null;
    const due = fetchedAt.add({ minutes: 30 });
    expect(await refresh(due)).toBe("failed");
    expect(await refresh(due.add({ minutes: 4 }))).toBe("not_due");
    answer = { status: 503, body: "" };
    expect(await refresh(due.add({ minutes: 5 }))).toBe("failed");
    expect(await refresh(due.add({ minutes: 14 }))).toBe("not_due");
    const row = await db.weatherForecast.findFirstOrThrow();
    expect([row.failures, row.errorCode]).toEqual([2, "weather_refused"]);
    expect(await getCurrentWeather(db, due.add({ minutes: 15 }))).toMatchObject({ status: "ok" });
    answer = { status: 200, body: BRISTOL };
    expect(await refresh(due.add({ minutes: 15 }))).toBe("updated");
    const healed = await db.weatherForecast.findFirstOrThrow();
    expect([healed.failures, healed.errorCode]).toEqual([0, null]);
  });

  it("refetches at once for a new place or new units, and drops a forecast for the old place", async () => {
    const now = fetchedAt.add({ hours: 1 });
    await setHousehold({ units: "imperial" });
    expect(await getCurrentWeather(db, now)).toMatchObject({
      status: "unavailable",
      units: "imperial",
    });
    expect(await refresh(now)).toBe("updated");
    const url = new URL((fake.mock.calls[0]?.[0] as URL).toString());
    expect(url.searchParams.get("temperature_unit")).toBe("fahrenheit");
    await setHousehold({ units: "metric", lat: 51.5 });
    answer = null;
    expect(await refresh(now)).toBe("failed");
    const row = await db.weatherForecast.findFirstOrThrow();
    expect([row.lat, row.forecast, row.fetchedAt]).toEqual([51.5, null, null]);
  });

  it("forgets the forecast when weather is turned off", async () => {
    await setHousehold({ settings: { weather: false } });
    expect(await refresh(fetchedAt.add({ hours: 2 }))).toBe("off");
    expect(await db.weatherForecast.count()).toBe(0);
    expect(fake).not.toHaveBeenCalled();
  });
});
