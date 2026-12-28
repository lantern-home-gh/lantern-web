// sign-out.tsx: signing out of the app, from the sidebar's person menu or from More. While changes still wait for
// the server it asks first, because signing out throws them away with the offline cache (SPEC Section 4.5).
"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { lanternHost } from "@/lib/host";
import { clearOfflineCache } from "@/lib/offline-cache";
import { useWriteQueue } from "@/lib/offline-writes";
import { turnPushOff } from "@/lib/push";
import { ConfirmDialog } from "./screens/family/dialogs";

/**
 * Ends this browser's session: notifications off first, then the sign-out and the offline cache, in the app or on
 * /login, which skipped turning notifications off, so that browser kept getting them (#1352).
 *
 * @returns `host` when the mobile app signed out (it shows its own sign-in), `browser` otherwise.
 *
 * Side effects: DELETE /api/v1/push/subscriptions, Better Auth's sign-out (or the host's), and clears the offline
 * cache.
 */
export async function endSession(): Promise<"host" | "browser"> {
  // While still signed in, so the server lets it go: the next person in this browser mustn't get this one's
  // notifications. A failure (offline) doesn't stop the sign-out; the server drops the subscription when the next
  // person turns notifications on here.
  await turnPushOff().catch(() => undefined);
  const host = lanternHost();
  if (host !== null) {
    // The mobile app revokes its token and asks for the password again (host.ts); the cache goes first all the same.
    await clearOfflineCache();
    await host.signOut();
    return "host";
  }
  await authClient().signOut();
  await clearOfflineCache();
  return "browser";
}

/**
 * Sign-out for a screen, with its confirmation.
 *
 * Side effects of signing out: turns this device's notifications off, ends the session, clears the offline cache and
 * its queued writes, and navigates to /login; in the mobile app, the host revokes its token instead of the session and
 * asks for the password again.
 *
 * @returns `signOut`, which signs out at once or first asks when changes wait; `dialog`, to render; and `signingOut`.
 */
export function useSignOut(): {
  readonly signOut: () => void;
  readonly dialog: ReactNode;
  readonly signingOut: boolean;
} {
  const t = useTranslations("app.signOut");
  const { waiting } = useWriteQueue();
  const [asking, setAsking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function run() {
    setSigningOut(true);
    if ((await endSession()) === "browser") {
      // A full navigation: /login is a server-rendered page outside the app, and the cache must not outlive the
      // session.
      window.location.assign("/login");
    }
  }

  return {
    signOut: () => {
      if (waiting > 0) setAsking(true);
      else void run();
    },
    signingOut,
    dialog: (
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("title")}
        description={t("description", { count: waiting })}
        confirmLabel={t("confirm")}
        onConfirm={run}
      />
    ),
  };
}
