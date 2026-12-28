// header.tsx: the member filter's state (SPEC Sections 8.3 and 8.11), kept in the URL so the calendar, the chips in
// its header, and a reload read the same choice.

import { navigate } from "./router";

/** The query parameter that lists the visible members' ids, comma-separated; absent means everyone. */
export const MEMBERS_PARAM = "members";

/**
 * The visible members from the URL.
 *
 * @param value - The parameter's value.
 * @returns The ids, or `null` when everyone is visible.
 */
export function readVisible(value: string | null): ReadonlySet<string> | null {
  if (value === null) return null;
  return new Set(value.split(",").filter((id) => id !== ""));
}

/**
 * Flips one member's visibility in the URL, which the calendar reads; everyone visible means no parameter.
 *
 * Side effect: replaces the current history entry.
 *
 * @param params - The page's query.
 * @param all - Every active member's id.
 * @param visible - The members visible now, or `null` for everyone.
 * @param id - The member tapped.
 */
export function toggleMember(
  params: URLSearchParams,
  all: readonly string[],
  visible: ReadonlySet<string> | null,
  id: string,
): void {
  const next = new Set(visible ?? all);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  const search = new URLSearchParams(params);
  if (next.size === all.length) search.delete(MEMBERS_PARAM);
  else search.set(MEMBERS_PARAM, [...next].join(","));
  const query = search.toString();
  navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
}
