// geocoding.ts: place search through Open-Meteo's geocoding API, the one call Lantern makes to it in M1.

// Called only when an admin presses Search (docs/decisions/64-place-search.md); the fetch is injectable so tests never
// touch the network (docs/integrations/open-meteo.md).

import type { Place } from "@app/shared";
import * as z from "zod";
import { UnavailableError } from "../../errors";

/** The endpoint, verified 2026-10-16 (docs/integrations/open-meteo.md). */
export const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";

/** How long one search may take before it counts as unavailable. */
const TIMEOUT_MS = 8000;

export interface GeocodingOptions {
  /** The fetch to use; tests pass a fake. */
  readonly fetch?: typeof fetch;
  /** The language results are translated to, as a lower-case two-letter code; `en` by default. */
  readonly language?: string;
  /** How many results to ask for (1 to 100); 8 by default. */
  readonly count?: number;
}

// The fields Lantern reads from a result. Open-Meteo leaves empty fields out rather than sending null, so every
// optional field is optional, not nullable.
const resultSchema = z.object({
  id: z.number(),
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  country: z.string().optional(),
  country_code: z.string().optional(),
  admin1: z.string().optional(),
  timezone: z.string().optional(),
});

// A search with no match has no `results` key at all.
const responseSchema = z.object({ results: z.array(resultSchema).optional() });

/**
 * Searches Open-Meteo for places matching a name or postal code. Network call: one GET to the geocoding endpoint,
 * with the query, the count, the language, and nothing else; no key, no household data.
 *
 * @param query - What the admin typed. Under two characters, nothing is sent: Open-Meteo answers nothing for it.
 * @param options - The fetch, language, and count.
 * @returns The places, in Open-Meteo's order of relevance; empty when nothing matches.
 * @throws UnavailableError when the service can't be reached, answers an error, or answers something unreadable.
 */
export async function searchPlaces(
  query: string,
  options: GeocodingOptions = {},
): Promise<Place[]> {
  const name = query.trim();
  if (name.length < 2) return [];
  const url = new URL(GEOCODING_URL);
  url.searchParams.set("name", name);
  url.searchParams.set("count", String(options.count ?? 8));
  url.searchParams.set("language", options.language ?? "en");
  url.searchParams.set("format", "json");
  const doFetch = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new UnavailableError("Place search can't be reached right now.", "geocoding_unavailable");
  }
  if (!response.ok) {
    throw new UnavailableError(
      `Place search answered ${String(response.status)}.`,
      "geocoding_unavailable",
    );
  }
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new UnavailableError(
      "Place search answered something unexpected.",
      "geocoding_unavailable",
    );
  }
  return (parsed.data.results ?? []).map(toPlace);
}

/**
 * One result as Lantern shows it: the name with its region and country, and the coordinates.
 *
 * @param result - Open-Meteo's result.
 * @returns The place.
 */
function toPlace(result: z.infer<typeof resultSchema>): Place {
  // "Bristol, England, United Kingdom"; a region or country equal to the name (city states) isn't repeated.
  const parts = [result.name, result.admin1, result.country].filter(
    (part, index, all): part is string => part !== undefined && all.indexOf(part) === index,
  );
  return {
    id: String(result.id),
    name: result.name,
    label: parts.join(", "),
    lat: result.latitude,
    lon: result.longitude,
    timezone: result.timezone ?? null,
    countryCode: result.country_code ?? null,
  };
}
