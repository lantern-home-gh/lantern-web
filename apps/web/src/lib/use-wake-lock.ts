// use-wake-lock.ts: keeps the screen on with the Screen Wake Lock API, for the display's shell and cook mode, through
// useKeepAwake.
"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on where the browser offers the Screen Wake Lock API (a secure context is needed), taking the
 * lock again whenever the page becomes visible, since the browser drops it when the page is hidden.
 *
 * Side effects: holds a screen wake lock while mounted.
 */
export function useWakeLock(): void {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return undefined;
    let sentinel: WakeLockSentinel | null = null;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((lock) => {
          sentinel = lock;
        })
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);
}
