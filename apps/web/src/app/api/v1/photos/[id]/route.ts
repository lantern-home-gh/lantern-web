// route.ts: PATCH /api/v1/photos/:id: a library photo hidden for good, its files deleted. There is no DELETE: Lantern
// deletes no photo in Immich, and one leaves when it leaves its Immich albums.

import { getDb, updatePhoto } from "@app/core";
import { photoParamsSchema, photoPatchSchema, type Photo, type PhotoPatch } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Hides a photo for good (adults and admins; a display after a PIN). 400 for a body other than `{ hidden: true }`, such
 * as a caption or showing one again (#1209); 403 without the right; 404 for a photo not in the library.
 * Side effects: as updatePhoto.
 */
export const PATCH = defineRoute<PhotoPatch, undefined, { id: string }>({
  method: "PATCH",
  plan: "photos",
  auth: "required",
  params: photoParamsSchema,
  body: photoPatchSchema,
  handler: ({ principal, params, body }): Promise<Photo> =>
    updatePhoto(getDb(), principal, params.id, body),
});
