// router.ts: the wall display's routing. /display is one page; the tab and the view inside it live in the path, as in
// the app, and a bare /display opens the display's home tab.
"use client";

import { screenPath, usePath, type ScreenTab } from "@/lib/navigation";

/**
 * The display's tabs, in SPEC Section 8.3's order; each module's joins when it ships. Rewards is a page under Chores
 * (`/display/chores/rewards`, #1212).
 */
export const DISPLAY_TABS = [
  "home",
  "calendar",
  "chores",
  "meals",
  "lists",
  "todos",
  "photos",
] as const satisfies readonly ScreenTab[];

export type DisplayTab = (typeof DISPLAY_TABS)[number];

/** What a display can open on (DSP-2): a tab, or Rewards, which opens under Chores. */
export type HomeTab = DisplayTab | "rewards";

/** The choices for a display's home tab, in the tabs' order with Rewards after Chores, where it was a tab. */
export const HOME_TABS: readonly HomeTab[] = [
  "home",
  "calendar",
  "chores",
  "rewards",
  "meals",
  "lists",
  "todos",
  "photos",
];

/** Where Rewards is: a page under Chores. */
const REWARDS_ROUTE = { tab: "chores", view: ["rewards"] } as const satisfies DisplayRoute;

/** Where the display is: the tab, and the view's path segments under it. */
export interface DisplayRoute {
  readonly tab: DisplayTab;
  readonly view: readonly string[];
}

/**
 * Whether a tab has shipped on the display.
 *
 * @param tab - A screen.
 * @returns True for one in {@link DISPLAY_TABS}.
 */
export function isDisplayTab(tab: string): tab is DisplayTab {
  return (DISPLAY_TABS as readonly string[]).includes(tab);
}

/**
 * Reads the route out of a path.
 *
 * @param pathname - The page's path, such as `/display/calendar`.
 * @param home - The display's home tab (DSP-2), for `/display` itself; one that hasn't shipped opens Home.
 * @returns The route; `/display` and an unknown tab open the home tab.
 */
export function parseDisplayPath(pathname: string, home: HomeTab = "home"): DisplayRoute {
  const [root, tab, ...view] = pathname.split("/").filter((segment) => segment !== "");
  // Rewards was a tab until it moved under Chores (#1212): its old address (a kiosk's start page) opens it there, as
  // does a display set to open on it.
  if (root === "display" && tab === "rewards") return { tab: "chores", view: ["rewards", ...view] };
  if (root !== "display" || tab === undefined || !isDisplayTab(tab)) {
    if (home === "rewards") return REWARDS_ROUTE;
    return { tab: isDisplayTab(home) ? home : "home", view: [] };
  }
  return { tab, view };
}

/**
 * Builds the path for a route.
 *
 * @param tab - The tab.
 * @param view - The view's segments under it.
 * @returns The path, which always names the tab.
 */
export function displayPath(tab: DisplayTab, ...view: readonly string[]): string {
  return screenPath("display", tab, ...view);
}

/**
 * The current route.
 *
 * @param home - The display's home tab.
 * @returns The route parsed from the page's path; updates on every navigation.
 */
export function useDisplayRoute(home: HomeTab = "home"): DisplayRoute {
  return parseDisplayPath(usePath(), home);
}
