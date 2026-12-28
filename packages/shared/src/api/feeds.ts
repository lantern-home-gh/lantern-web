// feeds.ts: calendar subscriptions on the wire: the plain-language failures a subscribed calendar can report, which
// Settings turns into a fix the admin can make.

import * as z from "zod";

/**
 * Why a calendar link couldn't be read. `invalid_link`: not a web or webcal address. `not_found`: the calendar is
 * gone or no longer public. `forbidden`: it needs a sign-in. `unreachable` and `timeout`: the server didn't answer.
 * `too_large`: over Lantern's limit. `not_calendar`: the link answers with something other than a calendar.
 * `server_error`: the calendar's server failed. `rate_limited`: it asked Lantern to slow down. `private_address`:
 * the link leads into a private network, which Lantern doesn't fetch from unless APP_ALLOW_PRIVATE_FETCH lists the
 * host (SPEC Section 9).
 */
export const FEED_ERROR_CODES = [
  "invalid_link",
  "not_found",
  "forbidden",
  "unreachable",
  "timeout",
  "too_large",
  "not_calendar",
  "server_error",
  "rate_limited",
  "private_address",
] as const;

export const feedErrorCodeSchema = z.enum(FEED_ERROR_CODES);

export type FeedErrorCode = z.infer<typeof feedErrorCodeSchema>;

/**
 * Where a subscribed calendar lives, for the steps and the fixes Settings shows: Google's secret addresses, iCloud's
 * public links, Proton's share links, or any other calendar link.
 */
export const FEED_PROVIDERS = ["icloud", "google", "proton", "other"] as const;

export const feedProviderSchema = z.enum(FEED_PROVIDERS);

export type FeedProvider = z.infer<typeof feedProviderSchema>;

/**
 * The provider behind a link or a host, from its host name alone: Google serves secret addresses from
 * calendar.google.com, Apple public links from `pNN-caldav.icloud.com` and `calendars.icloud.com`, and Proton share
 * links from its own domains.
 *
 * @param linkOrHost - A link as pasted (`webcal://`, `https://`, or without a scheme), or a bare host.
 * @returns The provider, or `other` for anything else, including text that isn't a link.
 */
export function feedProviderOf(linkOrHost: string): FeedProvider {
  const host = hostOf(linkOrHost);
  if (host === null) return "other";
  const within = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (within("google.com")) return "google";
  if (within("icloud.com")) return "icloud";
  if (within("proton.me") || within("protonmail.com")) return "proton";
  return "other";
}

function hostOf(linkOrHost: string): string | null {
  const text = linkOrHost.trim();
  if (text === "") return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    return null;
  }
}
