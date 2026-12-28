// router.ts: the app's own routing (SPEC Section 4.6).

// /app is one page; the tab and the view inside it live in the path, and moving between them is a `history.pushState`,
// which Next.js folds into `usePathname` without a server round trip, so the app keeps navigating once loaded even when
// the server is away.

"use client";

import { usePath } from "@/lib/navigation";

export { navigate } from "@/lib/navigation";

/**
 * The app's top-level sections, as the first path segment: Home, the dashboard the app opens on (DASH-1), which is
 * `/app` itself; the calendar, which keeps its view in the query (`/app/calendar?view=week`); the meals (`?date=` picks the week), the
 * lists (`/app/lists/<id>` opens one full width), the to-dos (`/app/todos/<id>` narrows to one to-do list; `new` and `<id>/edit` open the list editor), the
 * photos (`?album=` narrows them to one album), the budget (BUD-6: Month at `/app/budget`, then `plan`, `year`, `transactions`, and
 * `balances`, whose budget and period are in the query), the displays (DSP-1), and `more`, under which the Settings pages live. Sections for modules that
 * haven't shipped yet are left out (APP-2, as DSP-3 says). Rewards is a page under Chores (`/app/chores/rewards`, #1212).
 */
export const TABS = [
  "home",
  "calendar",
  "chores",
  "meals",
  "lists",
  "todos",
  "photos",
  "budget",
  "countdowns",
  "feeds",
  "imports",
  "displays",
  "more",
] as const;

export type Tab = (typeof TABS)[number];

/** Where the app is: the tab, and the view's path segments under it (`["settings", "family"]`). */
export interface AppRoute {
  readonly tab: Tab;
  readonly view: readonly string[];
}

const ROOT = "/app";

/**
 * Rewards was a section of its own until it moved under Chores (#1212): an address from then (a bookmark, a
 * notification already sent) opens it there.
 */
const OLD_REWARDS = "rewards";

/**
 * Whether a first path segment names one of the app's sections.
 *
 * @param segment - The segment after `/app`.
 * @returns True for a tab of {@link TABS}.
 */
function isTab(segment: string): segment is Tab {
  return (TABS as readonly string[]).includes(segment);
}

/**
 * Reads the route out of a path.
 *
 * @param pathname - The page's path, such as `/app/more/settings`.
 * @returns The route; anything unknown lands on Home, which is also `/app` itself.
 */
export function parseAppPath(pathname: string): AppRoute {
  const segments = pathname.split("/").filter((segment) => segment !== "");
  const [root, tab, ...view] = segments;
  if (root !== "app" || tab === undefined) return { tab: "home", view: [] };
  if (tab === OLD_REWARDS) return { tab: "chores", view: ["rewards", ...view] };
  if (!isTab(tab)) return { tab: "home", view: [] };
  return { tab, view };
}

/**
 * Whether a path is the app's but names no section of it, such as a mistyped `/app/nonsense`, which
 * {@link parseAppPath} reads as Home: the shell replaces it with `/app` and says so, rather than show Home under an
 * address that looks real (#1407). An old address the app still opens is known; a view under a known section is that
 * screen's to judge; and a path outside `/app` isn't the app's to correct.
 *
 * @param pathname - The page's path.
 * @returns True for an address to correct.
 */
export function isUnknownAppPath(pathname: string): boolean {
  const [root, tab] = pathname.split("/").filter((segment) => segment !== "");
  return root === "app" && tab !== undefined && tab !== OLD_REWARDS && !isTab(tab);
}

/**
 * Builds the path for a route.
 *
 * @param tab - The tab.
 * @param view - The view's segments under it.
 * @returns The path; Home is `/app` itself.
 */
export function appPath(tab: Tab, ...view: readonly string[]): string {
  if (tab === "home" && view.length === 0) return ROOT;
  return [ROOT, tab, ...view].join("/");
}

/**
 * The current route.
 *
 * @returns The route parsed from the page's path; updates on every navigation.
 */
export function useAppRoute(): AppRoute {
  return parseAppPath(usePath());
}
