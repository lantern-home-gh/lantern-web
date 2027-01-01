// providers.tsx: what every screen of the app and the display needs around it.

// The TanStack Query client, with its cache and its queued writes kept in IndexedDB for offline use, the toaster for
// their notices, and the service worker's registration.

"use client";

import { SerwistProvider } from "@serwist/turbopack/react";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { connectOnlineManager } from "@/lib/connectivity";
import { OfflineWriteNotices } from "@/lib/offline-notices";
import { isOfflineWrite } from "@/lib/offline-writes";
import {
  CACHE_MAX_AGE_MS,
  CACHE_VERSION,
  createCachePersister,
  shouldPersistQuery,
} from "@/lib/offline-cache";
import { createQueryClient } from "@/lib/query-client";

/**
 * Provides the query client, restored from and saved to IndexedDB, and registers the service worker. One client per
 * mounted shell, so a hot reload in development doesn't lose the cache and a test can mount its own. Queries wait
 * while the cache is restored, then all refetch; the shells check the cache's owner (`claimOfflineCache`).
 *
 * The worker is registered from the app and the display only, never from /login or /setup: by then the person is
 * signed in (or the display is paired), so the shells it precaches are the real ones, not a redirect. It is off in
 * development, where it would serve stale builds, and the browser leaves it out on plain-HTTP origins other than
 * localhost, where service workers don't exist.
 *
 * @param props - The children.
 * @param props.children - The app.
 */
export function AppProviders({ children }: { readonly children: ReactNode }) {
  const [client] = useState(() => {
    // In the browser, "online" means the server can be reached (connectivity.ts); queries and queued writes pause
    // while it can't.
    if (typeof window !== "undefined") connectOnlineManager();
    return createQueryClient();
  });
  const [persister] = useState(createCachePersister);
  return (
    <SerwistProvider
      swUrl="/serwist/sw.js"
      // Not in the mobile app's bundle either, whose files are already on the phone (docs/decisions/979-app-bundle.md).
      disable={process.env.NODE_ENV !== "production" || process.env.LANTERN_BUNDLE === "1"}
      // Pages are network-first (sw.ts), so there is nothing to cache on navigation; and a display that comes back
      // online catches up through its change stream rather than a reload.
      cacheOnNavigation={false}
      reloadOnOnline={false}
      // Classic, since Gecko before 147, which the photo frame app's web view is, can't register a module worker. The
      // build leaves no import or export in it (serwist/[path]/route.ts).
      options={{ scope: "/", type: "classic" }}
    >
      <PersistQueryClientProvider
        client={client}
        persistOptions={{
          persister,
          maxAge: CACHE_MAX_AGE_MS,
          buster: CACHE_VERSION,
          dehydrateOptions: {
            shouldDehydrateQuery: shouldPersistQuery,
            // Queued writes waiting for the server, paused or with a request in flight (saved as paused, so a reload
            // resumes them); other writes can't replay after a reload (no registered defaults).
            shouldDehydrateMutation: (mutation) =>
              isOfflineWrite(mutation) && mutation.state.status === "pending",
          },
        }}
        // The restored cache shows at once. Writes queued before a reload replay first (if the server can be reached;
        // otherwise the online manager resumes them when it can), then everything refetches: changes made while this
        // page was closed sent notices nobody heard, and the cache's own timestamps would keep it "fresh" for a while.
        // NOTE: nothing is returned, deliberately: the provider holds every query back until a returned promise
        // settles, and replaying waits for the server, which offline may be never.
        onSuccess={() => {
          void client.resumePausedMutations().then(() => client.invalidateQueries());
        }}
      >
        {children}
        <OfflineWriteNotices />
        <Toaster position="bottom-center" />
      </PersistQueryClientProvider>
    </SerwistProvider>
  );
}
