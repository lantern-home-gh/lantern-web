// route.ts: GET and POST /api/v1/upload/:token: an upload link's public page, for relatives without a login: the
// household's name, and a photo sent to wait for an adult's approval, or approved as it arrives where the link says so.

import { getDb, receiveUpload, uploadPage } from "@app/core";
import { UPLOAD_NOTE_HEADER } from "@app/shared";
import * as z from "zod";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

const paramsSchema = z.object({ token: z.string().min(1).max(100) });

/**
 * The note sent with a photo: the header's text, URI-decoded; null without one or for one that doesn't decode.
 *
 * @param request - The request.
 * @returns The note, or null.
 */
function noteOf(request: Request): string | null {
  const header = request.headers.get(UPLOAD_NOTE_HEADER);
  if (header === null) return null;
  try {
    return decodeURIComponent(header);
  } catch {
    return null;
  }
}

/** The household's name, and whether photos wait for approval, for the page (200). Public; 404 for a token that opens no live link. */
export const GET = defineRoute<undefined, undefined, { token: string }>({
  method: "GET",
  plan: "photos",
  auth: "public",
  params: paramsSchema,
  handler: async ({ params }) => json(await uploadPage(getDb(), params.token)),
});

/**
 * Keeps the photo sent as the body (201), whatever its Content-Type says, with the note in `x-upload-note`. Public;
 * 404 for a token that opens no live link; 409 `too_many_uploads` past 50 an hour for the link, or `storage_full` past
 * the storage limit; 422 `file_too_large` past 25 MB or `unsupported_file`. Side effects: as receiveUpload.
 */
export const POST = defineRoute<undefined, undefined, { token: string }>({
  method: "POST",
  plan: "photos",
  auth: "public",
  params: paramsSchema,
  handler: async ({ params, request }) =>
    json(await receiveUpload(getDb(), params.token, request.body, noteOf(request)), 201),
});
