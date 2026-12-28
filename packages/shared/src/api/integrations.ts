// integrations.ts: the integrations status page on the wire: each connected service, its last sync, and any error, for
// admins.

import * as z from "zod";
import { instantSchema } from "../temporal";
import { aiErrorCodeSchema } from "./ai";
import { feedErrorCodeSchema, feedProviderSchema } from "./feeds";
import { immichErrorCodeSchema } from "./immich";
import { inboxErrorCodeSchema } from "./inbox";
import { listSyncErrorCodeSchema, listSyncServiceSchema } from "./list-sync";
import { weatherErrorCodeSchema } from "./weather";

/** GET /integrations/status. */
export const integrationsStatusSchema = z.object({
  /** Subscribed calendars (CAL-5, CAL-6). */
  calendars: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      provider: feedProviderSchema,
      host: z.string(),
      intervalMinutes: z.int(),
      lastSyncedAt: instantSchema.nullable(),
      /** When the worker next fetches it: after its interval, or after the backoff while it fails. */
      nextSyncAt: instantSchema,
      errorCode: feedErrorCodeSchema.nullable(),
    }),
  ),
  /** Outbound feeds (CAL-12), and when a calendar app last fetched each. */
  feeds: z.array(
    z.object({ id: z.uuid(), name: z.string(), lastFetchedAt: instantSchema.nullable() }),
  ),
  /** Holiday calendars (CAL-9): worked out on the server, so nothing to sync. */
  holidays: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      country: z.string(),
      region: z.string().nullable(),
    }),
  ),
  /** The weather forecast (CAL-3); null while weather is off. */
  weather: z
    .object({
      lastFetchedAt: instantSchema.nullable(),
      /** When the worker fetches next; null before its first run. */
      nextAttemptAt: instantSchema.nullable(),
      errorCode: weatherErrorCodeSchema.nullable(),
    })
    .nullable(),
  /** The Immich connection (PHO-1); null while Immich isn't connected. */
  immich: z
    .object({
      address: z.string(),
      /** The albums linked from it. */
      albums: z.int(),
      lastSyncedAt: instantSchema.nullable(),
      /** When the worker syncs next: soon after a change, later after each failure. */
      nextSyncAt: instantSchema,
      errorCode: immichErrorCodeSchema.nullable(),
    })
    .nullable(),
  /** The household's mailbox (EML-1), never its password; null while none is connected. */
  inbox: z
    .object({
      host: z.string(),
      username: z.string(),
      folder: z.string(),
      /** When the watcher last read the folder; null before its first check. */
      lastCheckedAt: instantSchema.nullable(),
      errorCode: inboxErrorCodeSchema.nullable(),
    })
    .nullable(),
  /** The AI provider (AI-1), never its key; null while it's None. It's tested when saved, so it has no sync. */
  ai: z
    .object({
      kind: z.enum(["openai", "anthropic"]),
      model: z.string(),
      /** An OpenAI-compatible server's host; null for Anthropic's API. */
      host: z.string().nullable(),
    })
    .nullable(),
  /**
   * The duplicate products check (AI-7): when it last finished, and the provider's error from the last run that
   * failed, which the next good run clears; null while AI is off or before the first check.
   */
  duplicates: z
    .object({ checkedAt: instantSchema.nullable(), errorCode: aiErrorCodeSchema.nullable() })
    .nullable(),
  /** Lists mirrored into other services (LST-6), never their tokens. */
  listSyncs: z.array(
    z.object({
      id: z.uuid(),
      service: listSyncServiceSchema,
      /** The Lantern list's name. */
      listName: z.string(),
      remoteListName: z.string(),
      lastSyncedAt: instantSchema.nullable(),
      errorCode: listSyncErrorCodeSchema.nullable(),
    }),
  ),
  /**
   * Linked households (LNK-2): each one's name, when it was last heard from, and an error while pushes to it fail.
   * Optional, so a status cached before it was added still reads.
   */
  links: z
    .array(
      z.object({
        id: z.uuid(),
        peerName: z.string(),
        lastContactAt: instantSchema.nullable(),
        errorCode: z.enum(["link_unreachable"]).nullable(),
      }),
    )
    .optional(),
});

export type IntegrationsStatus = z.infer<typeof integrationsStatusSchema>;
