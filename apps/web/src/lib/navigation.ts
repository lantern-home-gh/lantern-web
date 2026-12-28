// navigation.ts: moving between screens without a server round trip, for the app (/app) and the wall display
// (/display), and the one way a screen shared by both builds its paths (docs/decisions/222-display-tabs.md).
"use client";

import { usePathname } from "next/navigation";
import { pushWithMotion } from "./screen-motion";

/** Where a shared screen is shown: the desktop app, or the wall display. */
export type Surface = "app" | "display";

/** The screens both surfaces show, in SPEC Section 8.3's order. Rewards is a page under Chores (#1212). */
export type ScreenTab = "home" | "calendar" | "chores" | "meals" | "lists" | "todos" | "photos";

/** Each surface's root path. */
const ROOTS: Readonly<Record<Surface, string>> = { app: "/app", display: "/display" };

/**
 * The path of a screen on a surface. A screen shared through `surface` pushes only paths built here:
 *
 * - a push into `/app/*` on a display leaves the wall display (the URL changes under a page that doesn't know the
 *   route, and the next load goes through the session check to /login), so nothing on a display may build one;
 * - a control whose target has no display route renders only when `surface === "app"`;
 * - a write a display can't make without a PIN goes through the screen's `requestPin`.
 *
 * ESLint keeps `appPath` out of the Lists, Meals, and To-dos screens to hold the first rule.
 *
 * @param surface - The app or the display.
 * @param tab - The screen.
 * @param view - The segments under it, such as a list's id.
 * @returns The path: what `appPath` returns for the app (`/app` itself for Home), and `/display/<tab>/...` for the
 *   display, which always names the tab because a bare `/display` opens the display's home tab.
 */
export function screenPath(surface: Surface, tab: ScreenTab, ...view: readonly string[]): string {
  if (surface === "app" && tab === "home" && view.length === 0) return ROOTS.app;
  return [ROOTS[surface], tab, ...view].join("/");
}

/** How {@link navigate} moves. */
export interface NavigateOptions {
  /** Swap the current entry instead of adding one (for filters and redirects, not for views); never drawn. */
  readonly replace?: boolean;
  /**
   * How a push is drawn on a phone (screen-motion.ts): `fade` for a tab switch, `plain` for none, or by default the
   * paths' own direction, a push deeper and a pop back.
   */
  readonly motion?: "fade" | "plain";
}

/**
 * Moves to a path without a server round trip. In the app on a phone, a push is drawn as a screen transition.
 *
 * Side effect: pushes (or replaces) a browser history entry; Next.js picks it up and re-renders with the new path.
 *
 * @param path - The path, from `appPath`, `displayPath`, or {@link screenPath}.
 * @param options - See {@link NavigateOptions}.
 */
export function navigate(path: string, options: NavigateOptions = {}): void {
  if (options.replace === true) window.history.replaceState(null, "", path);
  else {
    pushWithMotion(
      path,
      () => {
        window.history.pushState(null, "", path);
      },
      options.motion,
    );
  }
}

/**
 * The page's path, kept current through {@link navigate}'s pushes.
 *
 * @returns The path, such as `/display/calendar`.
 */
export function usePath(): string {
  return usePathname();
}
