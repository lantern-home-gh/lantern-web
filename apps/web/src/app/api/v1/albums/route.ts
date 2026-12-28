// route.ts: GET /api/v1/albums: the household's photo albums, the Immich albums an admin chose. Lantern makes, fills,
// and shares none of its own, so there is no POST (Settings → Integrations chooses albums).

import { getDb, listAlbums } from "@app/core";
import type { Album } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The albums, Recently added first, then by name. Everyone in the household and every display may. */
export const GET = defineRoute({
  method: "GET",
  plan: "photos",
  auth: "required",
  handler: ({ principal }): Promise<Album[]> => listAlbums(getDb(), principal),
});
