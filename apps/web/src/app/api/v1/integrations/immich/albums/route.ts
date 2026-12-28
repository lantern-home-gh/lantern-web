// route.ts: GET /api/v1/integrations/immich/albums: Immich's albums to choose from, each with the Lantern album
// showing it, and the linked albums Immich no longer lists.

import { getDb, listImmichAlbums } from "@app/core";
import type { ImmichAlbumChoice } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The choices, by name. Admins only (403 otherwise); 409 `immich_not_connected`, and 502 with Immich's code when the
 * server fails. Network calls: the server's albums.
 */
export const GET = defineRoute({
  method: "GET",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }): Promise<{ albums: ImmichAlbumChoice[] }> => ({
    albums: await listImmichAlbums(getDb(), principal),
  }),
});
