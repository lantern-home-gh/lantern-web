// route.ts: PUT and DELETE /api/v1/links/:id/albums/:albumId: sharing one of the household's Immich albums with a
// linked household, and stopping.

import { getDb, shareAlbum, unshareAlbum } from "@app/core";
import * as z from "zod";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
  albumId: string;
}

const paramsSchema = z.object({ id: z.uuid(), albumId: z.uuid() });

/**
 * Shares the album, repeatably (204); the worker pushes it within a minute. Admins only (403 otherwise); 404 for an
 * unknown link; 422 `not_shareable` for an album that isn't a live Immich one. Side effects: as shareAlbum.
 */
export const PUT = defineRoute<undefined, undefined, Params>({
  method: "PUT",
  plan: "photos",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await shareAlbum(getDb(), principal, params.id, params.albumId);
    return noContent();
  },
});

/**
 * Stops sharing it, repeatably (204), and tells the other household to remove its copy. Admins only (403 otherwise).
 * Network calls and side effects: as unshareAlbum.
 */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  plan: "photos",
  auth: "required",
  params: paramsSchema,
  handler: async ({ principal, params }) => {
    await unshareAlbum(getDb(), principal, params.id, params.albumId);
    return noContent();
  },
});
