// keep-awake.tsx: keeps the screen on while a screen such as cook mode is open: a wake lock wherever the browser has
// one, and on a wall display night mode held off, through a hold the display's shell counts.
"use client";

import { createContext, use, useEffect, type ReactNode } from "react";
import { useWakeLock } from "./use-wake-lock";

/** Takes a hold on the display's night mode and returns its release. */
type Hold = () => () => void;

// Null outside a display, where there is no night mode to hold off.
const KeepAwakeContext = createContext<Hold | null>(null);

/** Lets the screens inside keep a wall display out of night mode; `hold` is the shell's, which counts the holds. */
export function KeepAwakeProvider({
  hold,
  children,
}: {
  readonly hold: Hold;
  readonly children: ReactNode;
}) {
  return <KeepAwakeContext value={hold}>{children}</KeepAwakeContext>;
}

/**
 * Keeps the screen on while mounted: a screen wake lock, and on a display a hold on night mode, so its schedule
 * doesn't cover a recipe someone is cooking.
 *
 * Side effects: holds a wake lock and, on a display, a night-mode hold, both released on unmount.
 */
export function useKeepAwake(): void {
  useWakeLock();
  const hold = use(KeepAwakeContext);
  useEffect(() => hold?.(), [hold]);
}
