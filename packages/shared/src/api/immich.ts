// immich.ts: the Immich connection on the wire: the address and key an admin enters, the connection as Settings shows
// it (never its key), and the albums to choose from.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** Why a call to Immich failed (docs/integrations/immich.md, "Limits and errors"). */
export const IMMICH_ERROR_CODES = [
  "immich_unreachable",
  "immich_unauthorized",
  "immich_not_found",
  "immich_unsupported",
  "immich_bad_response",
] as const;

export const immichErrorCodeSchema = z.enum(IMMICH_ERROR_CODES);

export type ImmichErrorCode = z.infer<typeof immichErrorCodeSchema>;

/**
 * Body of PUT /integrations/immich: the server's address, with or without `/api`, and an API key. Leaving the key out
 * keeps the stored one, so the address can change on the same server (scheme, host, and port) without entering it
 * again.
 *
 * The address is stored and shown in plain text (the status, the audit log, the export), so one carrying a user name
 * or password, as for a proxy's basic auth, is refused rather than leaking that credential.
 */
export const immichConnectSchema = z.object({
  address: z
    .string()
    .trim()
    .max(2048)
    .pipe(
      z.url({ protocol: /^https?$/ }).refine(
        (value) => {
          const url = new URL(value);
          return url.username === "" && url.password === "";
        },
        { message: "No user name or password in the address." },
      ),
    ),
  apiKey: z.string().trim().min(1).max(512).optional(),
});

export type ImmichConnect = z.infer<typeof immichConnectSchema>;

/** The connection as Settings shows it: never its key. */
export const immichConnectionSchema = z.object({
  address: z.string(),
  /** The server's version when the connection was last tested, such as `3.3.5`. */
  version: z.string(),
  /** When a sync last finished without an error; null before the first. */
  lastSyncedAt: instantSchema.nullable(),
  /** The last sync's failure; null while healthy. */
  errorCode: immichErrorCodeSchema.nullable(),
  /** A sync is due (the worker runs it within a minute) or under way, as after Sync now. */
  syncing: z.boolean(),
  /** Short videos (PHO-7): whether the sync keeps the chosen albums' clips. */
  videos: z.boolean(),
  /** Videos the last sync left out for being over 30 seconds (or 100 MB); 0 while videos are off. */
  skippedVideos: z.int(),
  /** Where approved uploads go (PHO-8): one of the chosen albums, by Lantern's id; null until an admin chooses. */
  uploadsAlbumId: z.uuid().nullable(),
});

export type ImmichConnectionView = z.infer<typeof immichConnectionSchema>;

/** Body of PATCH /integrations/immich: turns Short videos on or off, or chooses where approved uploads go (PHO-8). */
export const immichSettingsSchema = z
  .object({ videos: z.boolean().optional(), uploadsAlbumId: z.uuid().nullable().optional() })
  .refine((body) => body.videos !== undefined || body.uploadsAlbumId !== undefined, {
    message: "Send videos or uploadsAlbumId.",
  });

export type ImmichSettings = z.infer<typeof immichSettingsSchema>;

/** Response of GET /integrations/immich: the connection, or null while Immich isn't connected. */
export const immichConnectionResponseSchema = z.object({
  connection: immichConnectionSchema.nullable(),
});

/** An Immich album to choose, and the Lantern album it is linked to. */
export const immichAlbumChoiceSchema = z.object({
  /** Immich's id for it. */
  id: z.guid(),
  name: z.string(),
  /** Its photos in Immich; null for a linked album Immich no longer lists. */
  assetCount: z.int().nullable(),
  /** The Lantern album showing it; null while it isn't linked. */
  albumId: z.uuid().nullable(),
  /** False for a linked album the key can no longer see: deleted in Immich, or no longer shared. */
  inImmich: z.boolean(),
});

export type ImmichAlbumChoice = z.infer<typeof immichAlbumChoiceSchema>;

/** Response of GET /integrations/immich/albums: Immich's albums and the linked ones it no longer lists, by name. */
export const immichAlbumsResponseSchema = z.object({ albums: z.array(immichAlbumChoiceSchema) });

/** The path of PUT and DELETE /integrations/immich/albums/:id: Immich's id for the album. */
export const immichAlbumParamsSchema = z.object({ id: z.guid() });
