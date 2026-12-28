// list-sync.ts: list sync's wire contract: the services a Lantern list can be mirrored into, why a sync failed, and
// the routes that test a service, add and remove a sync, and run one now.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** The services a list is mirrored into: Home Assistant's to-do lists, Grocy's and Mealie's shopping lists. */
export const LIST_SYNC_SERVICES = ["home_assistant", "grocy", "mealie"] as const;

export const listSyncServiceSchema = z.enum(LIST_SYNC_SERVICES);

export type ListSyncService = z.infer<typeof listSyncServiceSchema>;

/**
 * Why a sync, or a test of its address and token, failed: the service can't be reached (a network failure, a timeout,
 * or a 5xx); it refused the token; the remote list is gone; or it answered something Lantern can't read.
 */
export const LIST_SYNC_ERROR_CODES = [
  "sync_unreachable",
  "sync_unauthorized",
  "sync_not_found",
  "sync_bad_response",
] as const;

export const listSyncErrorCodeSchema = z.enum(LIST_SYNC_ERROR_CODES);

export type ListSyncErrorCode = z.infer<typeof listSyncErrorCodeSchema>;

/**
 * A service's address: http or https, with no user name or password in it, since the address is shown and exported
 * (the token is what's secret).
 */
const addressSchema = z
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
  );

/** Body of POST /list-syncs/test: a service, its address, and a token for it. */
export const listSyncConnectionSchema = z.object({
  service: listSyncServiceSchema,
  address: addressSchema,
  token: z.string().trim().min(1).max(4096),
});

export type ListSyncConnection = z.infer<typeof listSyncConnectionSchema>;

/** A list in the service, to mirror into. */
export const remoteListSchema = z.object({ id: z.string(), name: z.string() });

export type RemoteListChoice = z.infer<typeof remoteListSchema>;

/** Response of POST /list-syncs/test: the service's lists, which also shows the token works. */
export const listSyncTestResponseSchema = z.object({ lists: z.array(remoteListSchema) });

/** Body of POST /list-syncs: the connection, the Lantern list, and the remote list to mirror it into. */
export const listSyncCreateSchema = listSyncConnectionSchema.extend({
  listId: z.uuid(),
  remoteListId: z.string().trim().min(1).max(255),
});

export type ListSyncCreate = z.infer<typeof listSyncCreateSchema>;

/** A sync as Settings shows it: never its token. */
export const listSyncSchema = z.object({
  id: z.uuid(),
  listId: z.uuid(),
  service: listSyncServiceSchema,
  address: z.string(),
  remoteListId: z.string(),
  remoteListName: z.string(),
  /** When a run last finished without an error; null before the first. */
  lastSyncedAt: instantSchema.nullable(),
  /** The last run's failure; null while healthy. */
  errorCode: listSyncErrorCodeSchema.nullable(),
  /** A run is due (the worker runs it within a minute) or under way, as after Sync now or adding it. */
  syncing: z.boolean(),
});

export type ListSyncView = z.infer<typeof listSyncSchema>;

/** Response of GET /list-syncs. */
export const listSyncsResponseSchema = z.object({ syncs: z.array(listSyncSchema) });

/** Response of POST /list-syncs and of Sync now. */
export const listSyncResponseSchema = z.object({ sync: listSyncSchema });

/** Path parameters of /list-syncs/:id. */
export const listSyncParamsSchema = z.object({ id: z.uuid() });
