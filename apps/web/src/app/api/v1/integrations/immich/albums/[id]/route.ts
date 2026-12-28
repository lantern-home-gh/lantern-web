// route.ts: PUT and DELETE /api/v1/integrations/immich/albums/:id: an Immich album linked, as a Lantern album that
// shows it, or unlinked.

import { getDb, linkImmichAlbum, unlinkImmichAlbum } from "@app/core";
import { immichAlbumParamsSchema, type ImmichAlbumChoice } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Links the album, repeatably, and answers its choice. Admins only (403 otherwise); 404 `immich_not_found` for an
 * album the key can't see, 409 `immich_not_connected`, and 502 with Immich's code when the server fails. Network calls
 * and side effects: as linkImmichAlbum.
 */
export const PUT = defineRoute<undefined, undefined, { id: string }>({
  method: "PUT",
  plan: "photos",
  auth: "required",
  params: immichAlbumParamsSchema,
  handler: ({ principal, params }): Promise<ImmichAlbumChoice> =>
    linkImmichAlbum(getDb(), principal, params.id),
});

/**
 * Unlinks the album, repeatably (204): the Lantern album showing it is deleted softly, and its photos no other chosen
 * album holds leave the library. Admins only (403 otherwise). Side effects: as unlinkImmichAlbum.
 */
export const DELETE = defineRoute<undefined, undefined, { id: string }>({
  method: "DELETE",
  plan: "photos",
  auth: "required",
  params: immichAlbumParamsSchema,
  handler: async ({ principal, params }) => {
    await unlinkImmichAlbum(getDb(), principal, params.id);
    return noContent();
  },
});
