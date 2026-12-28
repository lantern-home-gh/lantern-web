// request.ts: next-intl's per-request configuration (wired in next.config.ts). Lantern has one locale per household
// and no locale in its URLs, so the locale and messages come from here, not from a route segment.

import { getRequestConfig } from "next-intl/server";
import { resolveHouseholdIntl } from "./household";
import en from "../../messages/en.json";

/** Every locale that has a messages file. */
const MESSAGES = { en } as const;

export default getRequestConfig(async () => {
  const { locale, timeZone } = await resolveHouseholdIntl();
  // A locale without its own messages (en-GB, or a language added later) formats in that locale and reads English.
  const language = locale.split("-")[0] ?? "en";
  const messages = language in MESSAGES ? MESSAGES[language as keyof typeof MESSAGES] : en;
  return { locale, timeZone, messages };
});
