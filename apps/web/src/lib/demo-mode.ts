// demo-mode.ts: whether the app runs as the browser demo, which `/me` can't tell, since the demo's environment is prod.

import { createContext, use } from "react";

/** True inside the browser demo: `ReadyDemo` provides it around the app (SITE-6). False everywhere else. */
export const DemoModeContext = createContext(false);

/**
 * Whether the app runs as the browser demo.
 *
 * @returns True inside the demo.
 */
export function useDemoMode(): boolean {
  return use(DemoModeContext);
}
