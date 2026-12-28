// route.ts: GET, PUT, PATCH, and DELETE /api/v1/integrations/immich: the Immich connection read without its key, tested
// and saved, its Short videos switch set, and disconnected.

import {
  connectImmich,
  disconnectImmich,
  getDb,
  getImmichConnection,
  setImmichUploadsAlbum,
  setImmichVideos,
} from "@app/core";
import {
  immichConnectSchema,
  immichSettingsSchema,
  type ImmichConnect,
  type ImmichConnectionView,
  type ImmichSettings,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/** The connection, never its key, or null while Immich isn't connected. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }): Promise<{ connection: ImmichConnectionView | null }> => ({
    connection: await getImmichConnection(getDb(), principal),
  }),
});

/**
 * Tests the address and key against the server and saves them; without a key, the stored one is tested, for an
 * address on the stored one's origin only. Admins only (403 otherwise); 422 `api_key_required` without a key to use,
 * or with Immich's code (`immich_unauthorized`, `immich_unreachable`, ...) when the test fails. Network calls and side
 * effects: as connectImmich.
 */
export const PUT = defineRoute<ImmichConnect>({
  method: "PUT",
  plan: "photos",
  auth: "required",
  body: immichConnectSchema,
  handler: async ({ principal, body }): Promise<{ connection: ImmichConnectionView }> => ({
    connection: await connectImmich(getDb(), principal, body),
  }),
});

/**
 * Turns Short videos on or off (PHO-7), or chooses where approved uploads go (PHO-8), and answers with the connection.
 * Admins only (403 otherwise); 404 while Immich isn't connected; 422 `not_chosen` for an uploads album that isn't one
 * of the chosen. Side effects: as setImmichVideos and setImmichUploadsAlbum.
 */
export const PATCH = defineRoute<ImmichSettings>({
  method: "PATCH",
  plan: "photos",
  auth: "required",
  body: immichSettingsSchema,
  handler: async ({ principal, body }): Promise<{ connection: ImmichConnectionView }> => {
    const db = getDb();
    let connection: ImmichConnectionView | undefined;
    if (body.videos !== undefined) connection = await setImmichVideos(db, principal, body.videos);
    if (body.uploadsAlbumId !== undefined) {
      connection = await setImmichUploadsAlbum(db, principal, body.uploadsAlbumId);
    }
    // The schema refuses a body with neither.
    if (connection === undefined) throw new Error("Nothing to change.");
    return { connection };
  },
});

/**
 * Disconnects Immich, repeatably (204): the key is deleted and every linked album unlinked. Admins only (403
 * otherwise). Side effects: as disconnectImmich.
 */
export const DELETE = defineRoute({
  method: "DELETE",
  plan: "photos",
  auth: "required",
  handler: async ({ principal }) => {
    await disconnectImmich(getDb(), principal);
    return noContent();
  },
});
