// holiday-ambience.tsx: what moves over the screen while a holiday mode is on: each holiday's own effect, such as
// winter's snow.
"use client";

import type { Holiday } from "@app/shared";
import type { ReactNode } from "react";
import { Snowfall } from "@/components/snowfall";

/** How busy each surface's effect is: a display's whole screen, or the app's Home. */
const AMOUNT = { display: 40, app: 24 } as const;

/**
 * The holiday's effect over the screen (THM-5). Decorative, taking no pointer events. The caller shows it only while
 * `useHolidayMode` names a holiday, so never under reduced motion; a display's shell also leaves it out under night
 * mode and the screensaver. A holiday added to `HOLIDAY_MODES` needs its effect here before it builds.
 *
 * @param props - Which holiday, and where.
 * @param props.holiday - The holiday whose effect falls.
 * @param props.surface - A display's whole screen, or the app's Home, which takes a lighter one.
 * @returns The effect.
 */
export function HolidayAmbience({
  holiday,
  surface,
}: {
  readonly holiday: Holiday;
  readonly surface: keyof typeof AMOUNT;
}) {
  const effects: Readonly<Record<Holiday, () => ReactNode>> = {
    winter: () => <Snowfall flakes={AMOUNT[surface]} />,
  };
  return effects[holiday]();
}
