// route.ts: GET /healthz, the liveness probe. The deploy pipeline reads the build SHA from it to confirm which build is
// live.

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Reports that the web process is serving requests, and which build it runs. It doesn't touch the database, so a
 * database outage doesn't make the container look dead and get it restarted; /readyz covers the database.
 *
 * @returns 200 with `{ status: "ok", version, sha }`, never cached.
 */
export function GET(): Response {
  return Response.json(
    {
      status: "ok",
      // next.config.ts inlines both at build time. Outside a build (tests, `next dev` without them) they fall back.
      version: process.env.APP_VERSION ?? "dev",
      sha: process.env.APP_BUILD_SHA ?? "unknown",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
