// offline-notices.tsx: the notice a queued write leaves when the queue gives up on it (SPEC Section 4.5): the server's
// state stands, and a brief toast says which change couldn't be saved and why.
"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import { isOfflineWrite, isRefused, writeLabel } from "./offline-writes";
import { refusalWords, waitedForServer } from "./write-refusals";

/** What the notices read of a mutation to tell whether it waited for the server: any mutation will do. */
type Watched = Parameters<typeof isOfflineWrite>[0] & {
  readonly state: Parameters<typeof waitedForServer>[0];
};

/**
 * Watches the queued writes and toasts each one the server refused or kept failing on, worded by the answer
 * (`refusalWords`): "made offline" only for a write seen waiting for the server, and the reason by its status and
 * code. Renders nothing; mounted once by the providers, beside the toaster. Writes that belonged to someone else go
 * silently (`ForeignWriteError`).
 */
export function OfflineWriteNotices() {
  const t = useTranslations("app.offlineWrites");
  const client = useQueryClient();
  useEffect(() => {
    const cache = client.getMutationCache();
    // The queued writes seen waiting for the server. The final error's state no longer shows an earlier pause or
    // network failure, so each one is noted as it happens; restored writes are noted as they're added, paused.
    const waited = new WeakSet<Watched>();
    const note = (mutation: Watched) => {
      if (isOfflineWrite(mutation) && waitedForServer(mutation.state)) waited.add(mutation);
    };
    for (const mutation of cache.getAll()) note(mutation);
    return cache.subscribe((event) => {
      const { mutation } = event;
      if (mutation === undefined) return;
      if (event.type !== "updated" || event.action.type !== "error") {
        note(mutation);
        return;
      }
      // TanStack types it `any`; it is read as unknown.
      const error = event.action.error as unknown;
      if (!isOfflineWrite(mutation) || !isRefused(error)) return;
      const title = writeLabel(mutation.state.variables);
      const words = refusalWords(error, {
        titled: title !== undefined,
        queued: waited.has(mutation),
      });
      toast.error(t(words.title, { title: title ?? "" }), {
        description: words.detail ?? t(words.reason),
      });
    });
  }, [client, t]);
  return null;
}
