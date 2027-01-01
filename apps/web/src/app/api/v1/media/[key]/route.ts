// route.ts: GET /api/v1/media/:key (PHO): a photo, or a video's clip, from Lantern's files, here or in its storage bucket,
// or passed on from Immich or a linked household, for anyone signed in to the household or a paired display.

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
 * credentials or with a ticket malformed, forged, expired, or for a signed-out app; 404 for an unknown, hidden, or
 * deleted photo, or one nobody has; 416 for a range past the file's end; 502 when the photo is there and Immich, or the
 * linked household that shares it (LNK-2), doesn't send it, with the code that says why, or `photos_unreachable` when the
 * storage bucket doesn't answer. Only a 200, a 206, and a 304 may be kept, and a clip from Immich, which has no ETag, not
 * at all.
 *
 * Network calls: Immich, the linked household, or the storage bucket, for a photo whose row says it's there, after every
 * check, and never for a HEAD or a 304. Where a bucket is set, it's also asked for a photo that should be on this server's
 * disk and isn't.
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
      // A key always names the same picture, unless there's no ETag; "private" keeps it out of shared caches.
      "Cache-Control":
        media.etag === null ? "private, no-cache" : "private, max-age=31536000, immutable",
      // SECURITY: the type comes from a fixed list; nosniff, a sandbox, and no sources keep a crafted file inert.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline",
      "Accept-Ranges": "bytes",
    });
    if (media.etag !== null) {
      headers.set("ETag", media.etag);
      if (request.headers.get("if-none-match") === media.etag) {
        return new Response(null, { status: 304, headers });
      }
    }
    // A range of an older copy would splice two files together, so a changed file is sent whole (RFC 9110, 13.1.5).
    const ifRange = request.headers.get("if-range");
    const range =
      ifRange === null || ifRange === media.etag
        ? parseByteRange(request.headers.get("range"))
        : null;
    const answer = await media.answer({
      range,
      head: request.method === "HEAD",
      signal: request.signal,
    });
    // It has no picture in it to keep.
    if (answer.status === 416) headers.set("Cache-Control", "no-store");
    for (const [name, value] of Object.entries(answer.headers)) headers.set(name, value);
    return new Response(answer.body, { status: answer.status, headers });
  },
});
