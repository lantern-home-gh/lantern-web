// clock.ts: fakes a page's clock for the E2E tests that need a fixed "now" (the axe walk, the display's zone) or
// time they can move on (the display's idle reload).

import type { Page } from "@playwright/test";

/**
 * Points the browser's `Temporal.Now` at the faked `Date.now()`. Playwright fakes `Date`, but the app's Temporal is the
 * browser's own where it has one (temporal-polyfill defers to it, and the test browser ships it), and native
 * `Temporal.Now` reads the system clock. A string script: the E2E tsconfig has no DOM types.
 */
const FOLLOW_FAKE_DATE = `(() => {
  const T = globalThis.Temporal;
  if (T === undefined) return;
  const instant = () => T.Instant.fromEpochMilliseconds(Date.now());
  const zone = (timeZone) => timeZone ?? T.Now.timeZoneId();
  T.Now.instant = instant;
  T.Now.zonedDateTimeISO = (timeZone) => instant().toZonedDateTimeISO(zone(timeZone));
  T.Now.plainDateTimeISO = (timeZone) => T.Now.zonedDateTimeISO(timeZone).toPlainDateTime();
  T.Now.plainDateISO = (timeZone) => T.Now.zonedDateTimeISO(timeZone).toPlainDate();
  T.Now.plainTimeISO = (timeZone) => T.Now.zonedDateTimeISO(timeZone).toPlainTime();
})();`;

/**
 * Freezes the page's clock at an instant, for `Date` and `Temporal.Now` alike.
 *
 * @param page - The page, before its first navigation.
 * @param at - The instant, as an ISO string such as `2032-02-11T10:30:00Z`.
 */
export async function freezeClock(page: Page, at: string): Promise<void> {
  await page.clock.setFixedTime(new Date(at));
  await page.addInitScript(FOLLOW_FAKE_DATE);
}

/**
 * Fakes the page's clock and timers from now, so a test can move time on with `page.clock.fastForward`, for `Date`,
 * the timers, and `Temporal.Now` alike.
 *
 * @param page - The page, before its first navigation.
 */
export async function installClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.addInitScript(FOLLOW_FAKE_DATE);
}
