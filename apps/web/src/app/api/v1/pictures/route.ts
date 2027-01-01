// route.ts: POST /api/v1/pictures: an avatar a member uploads, kept as Lantern's own picture for a write to set.

import { getDb, uploadPicture } from "@app/core";
import type { UploadedPicture } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Keeps the image sent as the request's body as a picture (201), whatever its Content-Type says: Lantern goes by its
 * bytes. Sets nothing: `PUT /me/avatar` or an admin's `PATCH /members/:id` sets it next. Any plan, since an avatar is
 * part of a member's profile. 401 without credentials, 403 for a display or a login without a member; 409
 * `too_many_uploads` past 20 an hour, or `storage_full` past the storage limit; 422 `file_too_large` past 15 MB,
 * `unsupported_file`, or `unreadable_file`. Side effects: as uploadPicture.
 */
export const POST = defineRoute({
  method: "POST",
  auth: "required",
  handler: async ({ principal, request }) => {
    const picture: UploadedPicture = await uploadPicture(getDb(), principal, request.body);
    return json(picture, 201);
  },
});
