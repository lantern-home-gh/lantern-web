// route.ts: PUT /api/v1/me/avatar: the signed-in member sets or clears their own photo avatar.

import { getDb, setOwnAvatar } from "@app/core";
import { ownAvatarSchema, type Member, type OwnAvatar } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Sets the signed-in member's photo avatar to a picture they uploaded or a library photo, or clears it with null, and
 * answers with the member. 401 without credentials, 403 for a display or a login without a member, 422 `unknown_photo`
 * for a photo that can't be a picture. Side effects: as setOwnAvatar.
 */
export const PUT = defineRoute<OwnAvatar>({
  method: "PUT",
  auth: "required",
  body: ownAvatarSchema,
  handler: ({ principal, body }): Promise<Member> => setOwnAvatar(getDb(), principal, body.photoId),
});
