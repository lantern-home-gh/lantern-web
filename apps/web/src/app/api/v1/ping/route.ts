// route.ts: GET /api/v1/ping: the server's clock, and an echo of the `echo` query parameter. The smallest endpoint,
// and the pattern every other route follows: schemas from @app/shared, defineRoute, a thin handler.

import { nowInstant, pingQuerySchema, type PingResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/** Answers with the current instant, and the `echo` parameter if one was sent. */
export const GET = defineRoute({
  method: "GET",
  auth: "public",
  query: pingQuerySchema,
  handler: ({ query }): PingResponse => ({ now: nowInstant(), echo: query.echo }),
});
