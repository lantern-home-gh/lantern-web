// page.tsx: the site root. Opens the desktop app, or the wall display on a kiosk install (KIOSK_MODE); the proxy has
// already sent everyone to /setup until the household exists.

import { isKioskMode } from "@app/core";
import { redirect } from "next/navigation";

// Per request, not at build: KIOSK_MODE belongs to the install, and the build has none.
export const dynamic = "force-dynamic";

/**
 * Redirects to /display on a kiosk install, to /app otherwise.
 *
 * @returns Never; `redirect` ends rendering.
 */
export default function RootPage(): never {
  redirect(isKioskMode() ? "/display" : "/app");
}
