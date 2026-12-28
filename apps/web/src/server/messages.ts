// messages.ts: words for text the server writes itself, outside a page, such as a list exported as a file, in the
// household's locale with the same messages and fallback as pages (i18n/request.ts).

import { createTranslator } from "next-intl";
import en from "../../messages/en.json";

/**
 * A translator for a locale. A locale without its own messages (en-GB, or a language added later) reads English.
 *
 * @param locale - Such as `en-GB`.
 * @returns next-intl's translator over every message.
 */
export function serverTranslator(locale: string) {
  return createTranslator({ locale, messages: en });
}
