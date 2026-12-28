// route.ts: GET /readyz, the readiness probe: is the database reachable, with every migration this build expects
// applied?

import { checkReadiness } from "@app/core";

// Evaluated on every request, never prerendered at build time (which would query the database during the build).
export const dynamic = "force-dynamic";

/**
 * Checks the database connection and migration status.
 *
 * @returns 200 when ready, otherwise 503; the body is the {@link checkReadiness} result. Never cached.
 */
export async function GET(): Promise<Response> {
  const readiness = await checkReadiness();
  return Response.json(readiness, {
    status: readiness.ready ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
