// list-sync-writes.ts: the writes Settings → Integrations makes for list sync: testing a service, adding a sync,
// removing one, and Sync now. Online only; each refreshes the syncs and the status.
"use client";

import {
  apiFetch,
  listSyncResponseSchema,
  listSyncTestResponseSchema,
  type ListSyncConnection,
  type ListSyncCreate,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Tests a service's address and token (`POST /list-syncs/test`), answering its lists to choose from.
 *
 * @returns The mutation; its input is the connection, its output the lists.
 */
export function useTestListSync() {
  return useApiMutation(
    (body: ListSyncConnection, headers) =>
      apiFetch(listSyncTestResponseSchema, "/list-syncs/test", { method: "POST", body, headers }),
    [],
  );
}

/**
 * Adds a sync (`POST /list-syncs`), which the worker runs within a minute.
 *
 * @returns The mutation; its input is the body.
 */
export function useAddListSync() {
  return useApiMutation(
    (body: ListSyncCreate, headers) =>
      apiFetch(listSyncResponseSchema, "/list-syncs", { method: "POST", body, headers }),
    ["list_sync", "calendar"],
  );
}

/**
 * Removes a sync (`DELETE /list-syncs/:id`); the other service's list keeps what it had.
 *
 * @returns The mutation; its input is the sync's id.
 */
export function useRemoveListSync() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/list-syncs/${id}`, { method: "DELETE", headers }),
    ["list_sync", "calendar"],
  );
}

/**
 * Sync now (`POST /list-syncs/:id/sync`), a backoff included.
 *
 * @returns The mutation; its input is the sync's id.
 */
export function useSyncListNow() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(listSyncResponseSchema, `/list-syncs/${id}/sync`, { method: "POST", headers }),
    ["list_sync", "calendar"],
  );
}
