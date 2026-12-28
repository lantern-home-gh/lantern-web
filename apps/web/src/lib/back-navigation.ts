// back-navigation.ts: a sub-page's way back to the page that opened it: the browser's own Back while its previous
// entry is that page, so it comes back as it was and the history gains no loop, or else its parent, pushed.
"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { MEMBERS_PARAM } from "@/app/app/header";
import { DATE_PARAM } from "./date-param";
import { navigate } from "./navigation";

/** A page opened from another through {@link openPage}: the opener's address, and the page's own. */
export interface Opened {
  readonly from: string;
  readonly to: string;
}

/** The query a sub-page carries from its opener and back: the day shown, and a display's member chips. */
const CARRIED = [DATE_PARAM, MEMBERS_PARAM] as const;

// NOTE: kept in memory rather than in the history entries' state, which Next.js's router rewrites on its own updates;
// a reload forgets it, and Back then pushes the parent page with the carried query.
let opened: readonly Opened[] = [];

/**
 * A path with the parts of a query a sub-page carries.
 *
 * @param path - The path, without a query.
 * @param search - The query to carry from, such as `location.search`.
 * @returns The path, with the day and the member chips from the query, if any.
 */
export function withCarriedQuery(path: string, search: string): string {
  const from = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of CARRIED) {
    const value = from.get(name);
    if (value !== null) kept.set(name, value);
  }
  const query = kept.toString();
  return query === "" ? path : `${path}?${query}`;
}

/**
 * Where Back from a page goes, by the pages opened so far. The latest page opened at this address is the one shown:
 * any opened after it were left with the browser's own Back.
 *
 * @param pages - The pages opened, oldest first.
 * @param shown - The address shown, its path and query.
 * @returns The opener's address, whose entry is the browser's previous one, or null when the page wasn't opened so;
 *   and the pages opened before it, which are what's left once it's gone back.
 */
export function backFrom(
  pages: readonly Opened[],
  shown: string,
): { readonly opener: string | null; readonly left: readonly Opened[] } {
  const at = pages.findLastIndex((page) => page.to === shown);
  const page = pages[at];
  return page === undefined
    ? { opener: null, left: pages }
    : { opener: page.from, left: pages.slice(0, at) };
}

/**
 * The address shown now.
 *
 * @returns Its path and query.
 */
function here(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Opens a sub-page, carrying the day shown and a display's member chips, and remembers who opened it for
 * {@link goBack}.
 *
 * Side effect: pushes a history entry.
 *
 * @param path - The sub-page's path, without a query, from `screenPath`.
 */
export function openPage(path: string): void {
  const to = withCarriedQuery(path, window.location.search);
  opened = [...opened, { from: here(), to }];
  navigate(to);
}

/**
 * Goes back from a sub-page: the browser's Back when it was opened through {@link openPage} from the previous entry,
 * else a push of its parent with the day and member chips carried back.
 *
 * Side effect: moves back in the history, or pushes an entry.
 *
 * @param parent - The parent page's path, without a query, from `screenPath`.
 */
export function goBack(parent: string): void {
  const back = backFrom(opened, here());
  if (back.opener === null) {
    navigate(withCarriedQuery(parent, window.location.search));
    return;
  }
  opened = back.left;
  window.history.back();
}

/**
 * The page the shown sub-page was opened from, for naming its way back.
 *
 * @returns The opener's address while Back returns to it, or null.
 */
export function useOpener(): string | null {
  const path = usePathname();
  const query = useSearchParams().toString();
  return backFrom(opened, query === "" ? path : `${path}?${query}`).opener;
}
