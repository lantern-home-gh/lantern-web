// places.ts: GET /api/v1/places?query=: place search for the household location, through Open-Meteo, only when an admin
// presses Search.

import * as z from "zod";

export const placeSchema = z.object({
  /** Open-Meteo's id, as a string. */
  id: z.string(),
  name: z.string(),
  /** The name with its region and country, as shown in the list. */
  label: z.string(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** The place's IANA zone when Open-Meteo knows it. */
  timezone: z.string().nullable(),
  countryCode: z.string().nullable(),
});

export const placesQuerySchema = z.object({
  query: z.string().trim().min(2).max(100),
});

export const placesResponseSchema = z.object({
  places: z.array(placeSchema),
});

export type Place = z.infer<typeof placeSchema>;
export type PlacesResponse = z.infer<typeof placesResponseSchema>;
