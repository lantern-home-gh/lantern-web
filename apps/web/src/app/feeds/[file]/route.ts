// route.ts: GET /feeds/<token>.ics: an outbound feed, for calendar apps to subscribe to. Public, outside /api/v1: the
// token in the link is the only credential, so no cookie is read or set.

// Unknown, malformed, and revoked tokens all answer the same 404; a link fetched too often answers 429.

import { AttemptLimiter, FEED_TOKEN_PATTERN, feedForToken, getDb, renderFeed } from "@app/core";
import { nowInstant } from "@app/shared";
import { createHash } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Fetches per link per hour. Calendar apps poll every few minutes at most (Apple's quickest auto-refresh is every
 * five), so this is far above any subscriber and stops one leaked link from keeping the server busy.
 */
const PER_HOUR = 120;
const limiter = new AttemptLimiter(PER_HOUR, 3600);

/**
 * Serves a feed. The ETag is a hash of the feed without its DTSTAMPs (which are the time of rendering), so an
 * unchanged calendar answers 304 to a subscriber that sends it back.
 *
 * @param request - The request.
 * @param context - The route's params.
 * @param context.params - `file`, which is `<token>.ics`.
 * @returns The feed, 304, 404, or 429.
 *
 * Side effects: sets the feed's `last_fetched_at`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await context.params;
  const token = file.endsWith(".ics") ? file.slice(0, -4) : "";
  // Anything that isn't shaped like a token is refused before the limiter, which would otherwise keep every string a
  // stranger sends (#1354).
  if (!FEED_TOKEN_PATTERN.test(token)) return new Response("Not found.", { status: 404 });
  const now = nowInstant();
  if (!limiter.allow(token, now)) {
    return new Response("Too many requests for this calendar.", {
      status: 429,
      headers: { "Retry-After": "3600" },
    });
  }
  const db = getDb();
  const feed = await feedForToken(db, token, now);
  if (feed === null) return new Response("Not found.", { status: 404 });
  const body = await renderFeed(db, feed, { now });
  const etag = `"${createHash("sha256")
    .update(body.replace(/^DTSTAMP:.*\r\n/gm, ""))
    .digest("hex")
    .slice(0, 32)}"`;
  const headers = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Cache-Control": "private, max-age=300",
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}
