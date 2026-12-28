// household-intl.tsx: formats the app in the household's locale and time zone once the household has loaded, rather
// than the device's, for the phone app's bundle and the browser demo, which have no server to render them in it.
"use client";

import { NextIntlClientProvider, useLocale, useTimeZone } from "next-intl";
import type { ReactNode } from "react";
import { useHousehold } from "./queries";

/**
 * Formats everything inside it in the household's locale and time zone once `/household` has loaded (or come back
 * from the offline cache), and in the page's own until then.
 *
 * A server-rendered page already starts in the household's (i18n/request.ts), so there it only follows a change made
 * in Settings without a reload. The phone app's bundle and the browser demo start in the device's, having no server to
 * render them, and without this, Home, the agenda, the calendar, and countdowns would count days in a zone other than
 * the household's, which Chores, To-dos, and Meals read from `household.timezone`, and new events would be saved with
 * the device's `tzid` (#1388). The provider stays rendered while the household loads, so the screens below it never
 * remount when it arrives; the messages, and everything else it isn't given, are its parent's.
 *
 * @param props - The children.
 * @param props.children - The app.
 * @returns The children, inside a provider in the household's locale and zone.
 * Side effects: reads `/household` through the query cache (`useHousehold`).
 */
export function HouseholdIntl({ children }: { readonly children: ReactNode }) {
  const household = useHousehold().data;
  const pageLocale = useLocale();
  const pageTimeZone = useTimeZone();
  return (
    <NextIntlClientProvider
      locale={household?.locale ?? pageLocale}
      timeZone={household?.timezone ?? pageTimeZone}
    >
      {children}
    </NextIntlClientProvider>
  );
}
