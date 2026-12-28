// immich-writes.ts: the writes Settings → Integrations makes for Immich: connecting, disconnecting, choosing an album,
// and Sync now. Online only; each refreshes the connection, the albums, and the status.
"use client";

import {
  apiFetch,
  immichAlbumChoiceSchema,
  immichConnectionResponseSchema,
  type ImmichConnect,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Tests an address and a key and saves them (`PUT /integrations/immich`). A blank key keeps the stored one.
 *
 * @returns The mutation; its input is the body.
 */
export function useConnectImmich() {
  return useApiMutation(
    (body: ImmichConnect, headers) =>
      apiFetch(immichConnectionResponseSchema, "/integrations/immich", {
        method: "PUT",
        body,
        headers,
      }),
    ["immich", "calendar"],
  );
}

/**
 * Sync now (`POST /integrations/immich/sync`): the worker syncs within a minute, after any sync under way, and its
 * `immich` notice refreshes the section once it ends.
 *
 * @returns The mutation; its input is empty.
 */
export function useSyncImmich() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(immichConnectionResponseSchema, "/integrations/immich/sync", {
        method: "POST",
        headers,
      }),
    ["immich"],
  );
}

/**
 * Turns Short videos on or off (`PATCH /integrations/immich`, PHO-7); the next sync brings the clips, or takes them away.
 *
 * @returns The mutation; its input is whether to keep clips.
 */
export function useSetImmichVideos() {
  return useApiMutation(
    ({ videos }: { videos: boolean }, headers) =>
      apiFetch(immichConnectionResponseSchema, "/integrations/immich", {
        method: "PATCH",
        body: { videos },
        headers,
      }),
    ["immich"],
  );
}

/**
 * Chooses where relatives' approved uploads go (`PATCH /integrations/immich` with `uploadsAlbumId`, PHO-8): one of the
 * chosen albums, or none.
 *
 * @returns The mutation; its input is Lantern's id for the album, or null.
 */
export function useSetImmichUploadsAlbum() {
  return useApiMutation(
    ({ uploadsAlbumId }: { uploadsAlbumId: string | null }, headers) =>
      apiFetch(immichConnectionResponseSchema, "/integrations/immich", {
        method: "PATCH",
        body: { uploadsAlbumId },
        headers,
      }),
    ["immich"],
  );
}

/**
 * Disconnects Immich (`DELETE /integrations/immich`), which unlinks every album.
 *
 * @returns The mutation; its input is empty.
 */
export function useDisconnectImmich() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(z.undefined(), "/integrations/immich", { method: "DELETE", headers }),
    ["immich", "calendar", "album", "photo"],
  );
}

/**
 * Chooses or unchooses an Immich album (`PUT` or `DELETE /integrations/immich/albums/:id`).
 *
 * @returns The mutation; its input is Immich's id for the album and whether it is chosen.
 */
export function useChooseImmichAlbum() {
  return useApiMutation(
    ({ id, chosen }: { id: string; chosen: boolean }, headers) =>
      chosen
        ? apiFetch(immichAlbumChoiceSchema, `/integrations/immich/albums/${id}`, {
            method: "PUT",
            headers,
          }).then(() => undefined)
        : apiFetch(z.undefined(), `/integrations/immich/albums/${id}`, {
            method: "DELETE",
            headers,
          }),
    ["immich", "calendar", "album", "photo"],
  );
}
