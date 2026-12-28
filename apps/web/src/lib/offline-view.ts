// offline-view.ts: what a screen shows for a read kept by day or by week: the answer for the day asked for, loading,
// or the notice that it isn't saved on this screen for offline use.

// Those reads keep the last answer on screen while the next one loads (`keepPreviousData`), which online lasts a
// moment; offline, or past midnight on a day nobody fetched, that stand-in would never be replaced, and a check on it
// would write yesterday's chore, which the server accepts (docs/decisions/190-offline-data.md).

/** A day's or a week's read as a screen shows it. */
export interface HeldRead<T> {
  /** The answer for what was asked for; never another day's standing in. */
  readonly data: T | undefined;
  /** Whether it's on its way: the server can be reached and the answer is loading. */
  readonly isPending: boolean;
  /** Whether it can't come until Lantern can be reached: offline, with nothing saved for it. */
  readonly unavailableOffline: boolean;
}

/**
 * A read's answer, kept only when it is for what was asked for.
 *
 * @param query - The query's state: its data (placeholder data too), and whether it is pending or fetching.
 * @param query.data - What it holds, perhaps the previous key's answer standing in.
 * @param query.isPending - Whether it has no answer of its own yet.
 * @param query.isFetching - Whether a request is under way, as one is for placeholder data online.
 * @param isFor - Whether an answer is the one asked for: the day's, or the week holding the day.
 * @param offline - Whether Lantern can't be reached (`useOffline`).
 * @returns What the screen shows.
 */
export function heldRead<T>(
  query: {
    readonly data: T | undefined;
    readonly isPending: boolean;
    readonly isFetching: boolean;
  },
  isFor: (data: T) => boolean,
  offline: boolean,
): HeldRead<T> {
  if (query.data !== undefined && isFor(query.data)) {
    return { data: query.data, isPending: false, unavailableOffline: false };
  }
  if (offline) return { data: undefined, isPending: false, unavailableOffline: true };
  return {
    data: undefined,
    isPending: query.isPending || query.isFetching,
    unavailableOffline: false,
  };
}
