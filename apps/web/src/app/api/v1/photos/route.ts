// route.ts: GET /api/v1/photos: a page of the library, newest first. Photos come only from Immich, so there is
// no POST: nobody uploads photos to Lantern.

import { getDb, listPhotos } from "@app/core";
import { photosQuerySchema, type PhotosQuery, type PhotosResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * A page of the library (`?after=<the last photo seen>&limit=&album=`), newest first, by when taken or, with
 * `order=added`, by when added: the photos ready to show, never a hidden one. Everyone in the household and every
 * display may.
 */
export const GET = defineRoute<undefined, PhotosQuery>({
  method: "GET",
  plan: "photos",
  auth: "required",
  query: photosQuerySchema,
  handler: ({ principal, query }): Promise<PhotosResponse> => listPhotos(getDb(), principal, query),
});
