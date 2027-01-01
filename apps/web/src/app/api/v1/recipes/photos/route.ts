// route.ts: POST /api/v1/recipes/photos: a recipe's cover photo sent from the editor, kept for the recipe's save to link.

import { getDb, uploadRecipePhoto } from "@app/core";
import type { RecipePhoto } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Keeps the image sent as the request's body as a recipe's photo (201), whatever its Content-Type says: Lantern goes by
 * its bytes. Links nothing: the recipe's `POST /recipes` or `PATCH /recipes/:id` names it as `photoId`. Any plan, since
 * a recipe's own photo isn't the photo library. 401 without credentials, 403 for a display or without
 * `activities.write`; 409 `too_many_uploads` past 20 an hour, or `storage_full` past the storage limit; 422
 * `file_too_large` past 15 MB, `unsupported_file`, or `unreadable_file`. Side effects: as uploadRecipePhoto.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: async ({ principal, request }) => {
    const photo: RecipePhoto = await uploadRecipePhoto(getDb(), principal, request.body);
    return json(photo, 201);
  },
});
