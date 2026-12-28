// setup-gate.ts: sends every page to /setup until first-run setup has run. The redirect is a convenience for people;
// the API enforces setup on its own (auth, and 409 from /setup afterwards).

import { getDb, householdExists } from "@app/core";

/** Paths that never redirect: setup itself, the API, health, and the build's own assets. */
const EXEMPT = ["/setup", "/api/", "/_next/", "/healthz", "/readyz"];

/**
 * Whether a request path is one that waits for setup.
 *
 * @param pathname - The request's path.
 * @returns False for the setup page, the API, the health endpoints, the build's assets, and files such as icons;
 *   true for every page.
 */
export function pageNeedsSetup(pathname: string): boolean {
  if (
    EXEMPT.some((prefix) => pathname === prefix.replace(/\/$/, "") || pathname.startsWith(prefix))
  ) {
    return false;
  }
  // A path with an extension is a file (favicon.ico, manifest.webmanifest), not a page.
  return !/\.[a-z0-9]+$/i.test(pathname);
}

// Setup never comes undone while the process lives (a reset means a new database and a restart), so once a household
// is seen, no later request queries again. Until then, every page request costs one indexed lookup.
let seen = false;

/**
 * Whether setup has run, cached once it has.
 *
 * @param exists - Checks the database; defaults to the real household table. Tests pass their own.
 * @returns True once a household exists, false while none does, and null when the database couldn't say. Unknown is
 *   not "not yet": counted as one, a database restart sent every page, a wall display's too, to /setup, and from there
 *   on to the sign-in page, stranding a kiosk (#1357). Unknown lets the page itself fail or render.
 */
export async function isSetupComplete(
  exists: () => Promise<boolean> = () => householdExists(getDb()),
): Promise<boolean | null> {
  if (seen) return true;
  try {
    seen = await exists();
  } catch {
    return null;
  }
  return seen;
}

/**
 * Forgets the cached answer; for tests.
 */
export function resetSetupGate(): void {
  seen = false;
}
