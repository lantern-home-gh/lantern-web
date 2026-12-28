// household-intl.test.ts: the app formats in the household's locale and zone once the household is cached, and in the
// page's own until then, rendered on the server's renderer so no DOM is needed.

import { householdSchema, type Household } from "@app/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider, useLocale, useTimeZone } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { HouseholdIntl } from "./household-intl";
import { queryKeys } from "./query-keys";

/** A New York household, its settings all defaults. */
const HOUSEHOLD: Household = householdSchema.parse({
  id: "01890a5d-ac96-774b-bcce-b302099a8057",
  name: "The Testers",
  timezone: "America/New_York",
  locale: "en-US",
  timeFormat: "h12",
  weekStart: 0,
  units: "imperial",
  location: null,
  settings: {},
});

/**
 * Prints the locale and zone the screens below the provider would format in.
 *
 * @returns Them, as text.
 */
function Probe() {
  return `${useLocale()} ${useTimeZone() ?? "no zone"}`;
}

/**
 * Renders the probe inside `HouseholdIntl` on a page in Tokyo's zone and New Zealand English, as a travelling phone's.
 *
 * @param household - The household in the query cache, or none while it loads.
 * @returns The probe's text.
 */
function render(household: Household | undefined): string {
  const client = new QueryClient();
  if (household !== undefined) client.setQueryData(queryKeys.household, household);
  // Children as props: the providers' types require them there, which createElement's third argument doesn't satisfy.
  const app = createElement(HouseholdIntl, { children: createElement(Probe) });
  const queries = createElement(QueryClientProvider, { client, children: app });
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en-NZ",
      timeZone: "Asia/Tokyo",
      messages: en,
      children: queries,
    }),
  );
}

describe("HouseholdIntl", () => {
  // The phone app and the demo start in the device's zone; without the provider, Home and the calendar would count
  // days there while Chores and To-dos count them in the household's (#1388).
  it("APP-6: formats in the household's locale and zone once it's loaded", () => {
    expect(render(HOUSEHOLD)).toBe("en-US America/New_York");
  });

  it("keeps the page's own while the household loads", () => {
    expect(render(undefined)).toBe("en-NZ Asia/Tokyo");
  });
});
