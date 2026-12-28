// geocoding.test.ts: the Open-Meteo place search against recorded responses (docs/integrations/open-meteo.md): the
// request it sends, how results map, and that an unreachable, failing, or unreadable service is `unavailable`.

import { describe, expect, it, vi } from "vitest";
import { UnavailableError } from "../../errors";
import { GEOCODING_URL, searchPlaces } from "./geocoding";

// Two results of `?name=Bristol&count=2&language=en&format=json`, recorded 2026-10-16, trimmed to the fields
// Lantern reads plus a few it ignores.
const BRISTOL = {
  results: [
    {
      id: 2654675,
      name: "Bristol",
      latitude: 51.45523,
      longitude: -2.59665,
      elevation: 11,
      feature_code: "PPLA2",
      country_code: "GB",
      admin1_id: 6269131,
      admin2_id: 3333129,
      timezone: "Europe/London",
      population: 430713,
      postcodes: ["BS1", "BS2"],
      country_id: 2635167,
      country: "United Kingdom",
      admin1: "England",
      admin2: "Bristol",
    },
    {
      id: 4931972,
      name: "Bristol",
      latitude: 41.67176,
      longitude: -71.26616,
      feature_code: "PPL",
      country_code: "US",
      timezone: "America/New_York",
      country: "United States",
      admin1: "Rhode Island",
      admin2: "Bristol",
    },
  ],
  generationtime_ms: 1.2,
};

/**
 * A fetch that answers every request the same way and remembers what it was asked.
 *
 * @param body - The JSON to answer, or `null` for an unreadable body.
 * @param status - The status.
 * @returns The fake and its calls.
 */
function fakeFetch(body: unknown, status = 200) {
  const calls: URL[] = [];
  const doFetch = vi.fn((input: string | URL | Request) => {
    calls.push(new URL(input instanceof Request ? input.url : input));
    const text = body === null ? "<html>" : JSON.stringify(body);
    return Promise.resolve(
      new Response(text, { status, headers: { "Content-Type": "application/json" } }),
    );
  }) as unknown as typeof fetch;
  return { doFetch, calls };
}

describe("searchPlaces", () => {
  it("sends the query, count, language, and format, and nothing else", async () => {
    const { doFetch, calls } = fakeFetch(BRISTOL);
    await searchPlaces("  Bristol ", { fetch: doFetch, language: "de", count: 2 });
    expect(calls).toHaveLength(1);
    const [url] = calls;
    expect(`${url?.origin ?? ""}${url?.pathname ?? ""}`).toBe(GEOCODING_URL);
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      name: "Bristol",
      count: "2",
      language: "de",
      format: "json",
    });
  });

  it("maps results to places with a readable label, in Open-Meteo's order", async () => {
    const { doFetch } = fakeFetch(BRISTOL);
    const places = await searchPlaces("Bristol", { fetch: doFetch });
    expect(places).toEqual([
      {
        id: "2654675",
        name: "Bristol",
        label: "Bristol, England, United Kingdom",
        lat: 51.45523,
        lon: -2.59665,
        timezone: "Europe/London",
        countryCode: "GB",
      },
      {
        id: "4931972",
        name: "Bristol",
        label: "Bristol, Rhode Island, United States",
        lat: 41.67176,
        lon: -71.26616,
        timezone: "America/New_York",
        countryCode: "US",
      },
    ]);
  });

  it("answers nothing for no match and for a query under two characters, without a request", async () => {
    const { doFetch, calls } = fakeFetch({ generationtime_ms: 0.4 });
    expect(await searchPlaces("Zzzzqx", { fetch: doFetch })).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(await searchPlaces(" B ", { fetch: doFetch })).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("is unavailable when the service fails, answers an error, or answers something unreadable", async () => {
    const failing = vi.fn(() => Promise.reject(new Error("ECONNRESET"))) as unknown as typeof fetch;
    await expect(searchPlaces("Bristol", { fetch: failing })).rejects.toBeInstanceOf(
      UnavailableError,
    );
    await expect(
      searchPlaces("Bristol", {
        fetch: fakeFetch({ error: true, reason: "Too many" }, 429).doFetch,
      }),
    ).rejects.toBeInstanceOf(UnavailableError);
    await expect(
      searchPlaces("Bristol", { fetch: fakeFetch(null).doFetch }),
    ).rejects.toBeInstanceOf(UnavailableError);
    await expect(
      searchPlaces("Bristol", { fetch: fakeFetch({ results: [{ id: "x" }] }).doFetch }),
    ).rejects.toBeInstanceOf(UnavailableError);
  });
});
