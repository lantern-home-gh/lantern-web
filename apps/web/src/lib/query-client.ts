// query-client.ts: the TanStack Query client the app and the display share, with the defaults the offline model needs
// (SPEC Section 4.5).

// Data stays usable for a week between refreshes, and nothing is refetched in a loop while the server is away.

import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@app/shared";
import { CACHE_MAX_AGE_MS } from "./offline-cache";
import { registerChoreWrites } from "./offline-writes-chores";
import { registerHabitWrites } from "./offline-writes-habits";
import { registerBudgetWrites } from "./offline-writes-budget";
import { registerEventWrites } from "./offline-writes-events";
import { registerListWrites } from "./offline-writes-lists";
import { registerMealWrites } from "./offline-writes-meals";

/**
 * Creates a query client with the app's defaults.
 *
 * @returns A new client, with the queued writes registered; one per browser session, created where the provider
 *   mounts.
 */
export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        // Half a minute before a mounted query is considered stale; the change notices (#48) invalidate sooner.
        staleTime: 30_000,
        // As long as the persisted cache lasts (DSP-8): a query dropped from memory is dropped from IndexedDB too.
        gcTime: CACHE_MAX_AGE_MS,
        // A 4xx won't change on a retry; a network failure gets one more try before the screen shows it.
        retry: (count, error) => !(error instanceof ApiError) && count < 1,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
    },
  });
  // Before the offline cache is restored, so writes queued in an earlier session know what to do (DSP-8). Each module
  // whose writes queue registers them here.
  registerEventWrites(client);
  registerListWrites(client);
  registerMealWrites(client);
  registerChoreWrites(client);
  registerHabitWrites(client);
  registerBudgetWrites(client);
  return client;
}
