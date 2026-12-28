// route.ts: GET /api/v1/media/:key (PHO): a photo's file, or a video's clip, for anyone signed in to the household or a
// paired display.

// Photos are private: the browser may cache one for good (a key never changes its picture), but nothing shared may, and
// the file can't run as anything but an image or a video. Any file can be asked for in ranges, which is how a video
// element reads a clip; Safari plays none without them (PHO-7). The mobile app's images can't send its token, so they
// carry a media ticket instead (`?ticket=`, media-tickets.ts), which this route alone accepts.

import { UnauthenticatedError, getDb, openMedia, principalFromMediaTicket } from "@app/core";
import { mediaParamsSchema } from "@app/shared";
import { parseByteRange } from "@/server/byte-range";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  key: string;
}

/**
 * Sends the file, or 304 when the browser's copy is current, or 206 with the one range a `Range` header asks for
 * (`parseByteRange`) while `If-Range` names the current ETag or is absent. 400 for a malformed key; 401 without
 * credentials or with a ticket malformed, forged, expired, or for a signed-out app; 404 for an unknown, hidden, or deleted photo, or a missing file; 416 for a range past the file's end.
 */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  // Public, so a request with only a ticket reaches the handler, which turns the ticket into its principal or refuses.
  auth: "public",
  params: mediaParamsSchema,
  handler: async ({ request, principal: requester, params }): Promise<Response> => {
    const db = getDb();
    const ticket = new URL(request.url).searchParams.get("ticket");
    const principal =
      requester.kind === "anonymous" && ticket !== null
        ? await principalFromMediaTicket(db, ticket)
        : requester;
    if (principal === null || principal.kind === "anonymous") {
      throw new UnauthenticatedError("Sign in to see the household's photos.");
    }
    const media = await openMedia(db, principal, params.key);
    const headers = new Headers({
      ETag: media.etag,
      // A key always names the same picture; "private" keeps it out of shared caches.
      "Cache-Control": "private, max-age=31536000, immutable",
      // SECURITY: the type comes from a fixed list; nosniff, a sandbox, and no sources keep a crafted file inert.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline",
      "Accept-Ranges": "bytes",
    });
    if (request.headers.get("if-none-match") === media.etag) {
      return new Response(null, { status: 304, headers });
    }
    headers.set("Content-Type", media.contentType);
    // A range of an older copy would splice two files together, so a changed file is sent whole (RFC 9110, 13.1.5).
    const ifRange = request.headers.get("if-range");
    const range =
      ifRange === null || ifRange === media.etag
        ? parseByteRange(request.headers.get("range"), media.size)
        : null;
    if (range === "unsatisfiable") {
      headers.set("Content-Range", `bytes */${String(media.size)}`);
      return new Response(null, { status: 416, headers });
    }
    if (range !== null) {
      headers.set(
        "Content-Range",
        `bytes ${String(range.start)}-${String(range.end)}/${String(media.size)}`,
      );
      headers.set("Content-Length", String(range.end - range.start + 1));
      return new Response(media.open(range), { status: 206, headers });
    }
    headers.set("Content-Length", String(media.size));
    return new Response(media.open(), { headers });
  },
});
