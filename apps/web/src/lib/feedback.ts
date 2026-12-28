// feedback.ts: the address More → Report a bug opens: the household's feedback form with the running version
// and the surface, and nothing about the household.

import { DEFAULT_FEEDBACK_URL } from "@app/shared";

/** Where the report comes from, as the form reads it: the app (in a browser or the phone app) or a wall display. */
export type FeedbackSurface = "app" | "display";

/**
 * The feedback form's address for this page. Only the version and the surface are added (Section 9): the household's
 * name, address, and people never go in it, and Lantern makes no request of its own, since the person's browser opens
 * it. Either one already in the configured address is replaced, so the form never reads two.
 *
 * @param base - The form (`feedbackUrl` from `/household`); null when the install hides it; undefined from a server
 *   from before FB-4, which couldn't hide it, so the Lantern Home form ({@link DEFAULT_FEEDBACK_URL}), as that
 *   server's own default would have been (#1777).
 * @param version - The running version (`PAGE_VERSION`).
 * @param surface - Where the person is.
 * @returns The address with `version` and `surface` set, or null with no form or one that isn't an http(s) URL.
 */
export function feedbackAddress(
  base: string | null | undefined,
  version: string,
  surface: FeedbackSurface,
): string | null {
  const form = base === undefined ? DEFAULT_FEEDBACK_URL : base;
  if (form === null || form === "") return null;
  let url: URL;
  try {
    url = new URL(form);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.searchParams.set("version", version);
  url.searchParams.set("surface", surface);
  return url.toString();
}
