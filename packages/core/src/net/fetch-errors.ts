// fetch-errors.ts: what went wrong fetching a user-submitted address, as the codes calendar subscriptions and recipe
// imports both report: refused for a private address, timed out, unreachable, or the server's own answer.

import { BlockedAddressError } from "./guarded-fetch";

/** Why a fetch failed before the server answered. */
export type FetchFailure = "private_address" | "timeout" | "unreachable";

/** Why the server's answer can't be used. */
export type StatusFailure = "not_found" | "forbidden" | "rate_limited" | "server_error";

/**
 * Classifies a fetch that threw.
 *
 * @param error - What the guarded fetch threw.
 * @returns `private_address` when the guard refused the address (directly or as the cause), `timeout` for an
 *   abort or timeout, and `unreachable` otherwise.
 */
export function classifyFetchError(error: unknown): FetchFailure {
  if (
    error instanceof BlockedAddressError ||
    (error instanceof Error && error.cause instanceof BlockedAddressError)
  ) {
    return "private_address";
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return "timeout";
  }
  return "unreachable";
}

/**
 * The code for a failed status.
 *
 * @param status - The HTTP status, not 2xx.
 * @returns `not_found` (404, 410), `forbidden` (401, 403), `rate_limited` (429), or `server_error`.
 */
export function codeForStatus(status: number): StatusFailure {
  if (status === 404 || status === 410) return "not_found";
  if (status === 401 || status === 403) return "forbidden";
  if (status === 429) return "rate_limited";
  return "server_error";
}
