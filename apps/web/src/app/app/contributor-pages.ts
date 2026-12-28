// contributor-pages.ts: which of the app's addresses the contributor may open, whose app is Photos alone.

import type { AppRoute } from "./router";

/**
 * More's pages that are the person's own, not the household's: the menu itself, their password, their phones, and
 * What's new.
 */
const OWN_PAGES = new Set(["", "password", "apps", "whats-new"]);

/**
 * Whether the contributor may stay on an address. Everything of the household's but its photos is closed to them,
 * so any other address leads to Photos; More's own pages stay open, since a contributor with a login changes their
 * password, lists their phones, and reads What's new there. Notifications stays closed: the server refuses their push
 * subscriptions.
 *
 * @param route - Where the app is.
 * @returns True for Photos and More's own pages.
 */
export function contributorMayOpen(route: AppRoute): boolean {
  if (route.tab === "photos") return true;
  return route.tab === "more" && route.view.length <= 1 && OWN_PAGES.has(route.view[0] ?? "");
}
