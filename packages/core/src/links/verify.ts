// verify.ts: a signed request from a linked household checked on arrival: its link, signature, timestamp, and nonce,
// so a forged, changed, stale, or replayed request is refused before anything reads it.

import { nowInstant, type Temporal } from "@app/shared";
import * as z from "zod";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { UnauthenticatedError, ValidationFailedError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";
import { LINK_HEADERS, NONCE_KEEP_MS, checkSignature } from "./signing";

/** The largest body a linked household may send: a page of shared events or photos' details. */
const MAX_LINKED_BYTES = 2 * 1024 * 1024;

/** Why a linked request is refused, as its 401's code. */
export const LINK_REFUSALS = [
  "link_unsigned",
  "link_unknown",
  "link_stale",
  "link_bad_signature",
  "link_replayed",
] as const;

/** A link's id as the header carries it: anything else is refused before it reaches a `uuid` column's lookup. */
const linkIdSchema = z.uuid();

/** A request as received: its method, path and query, headers, and body's bytes. */
export interface ReceivedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
}

/**
 * The refusal for a link this household doesn't have.
 *
 * @returns An UnauthenticatedError `link_unknown`.
 */
function noSuchLink(): UnauthenticatedError {
  return new UnauthenticatedError("This household has no such link.", "link_unknown");
}

/**
 * Checks a request from a linked household, and records its nonce. The nonce is stored only once the signature
 * stands, so a forger can't use up a link's nonces; it's stored with the link's id under a unique key, so of two copies
 * of one request arriving together, one is refused.
 *
 * Nonces past ten minutes are cleared, since a request that old is refused by its timestamp anyway. That, and noting
 * when the link was last heard from, happen once a minute at most: a linked household asks for every picture it shows,
 * and a page of an album is dozens. A nonce kept longer than it needs only refuses more.
 *
 * @param db - The database client.
 * @param request - The request.
 * @param publicKeyFor - The public key of the link a request names, or null for a link this household doesn't have.
 * @param now - The time; now by default.
 * @returns The link's id.
 * @throws UnauthenticatedError with `link_unsigned` (headers missing or malformed), `link_unknown`, `link_stale` (a
 *   timestamp over five minutes off), `link_bad_signature` (forged, or changed in transit), or `link_replayed`.
 * Side effects: inserts the `link_nonce` row. Once a minute for each link, sets its last contact and deletes nonces older
 *   than ten minutes.
 */
export async function verifyLinkRequest(
  db: Db,
  request: ReceivedRequest,
  publicKeyFor: (linkId: string) => Promise<string | null>,
  now: Temporal.Instant = nowInstant(),
): Promise<string> {
  const linkId = request.headers.get(LINK_HEADERS.link);
  // Checked as a UUID, not only its characters: a malformed id would reach the `uuid` column's lookup and fail there
  // as a 500, on a public route, rather than the 401 a request without a link gets.
  if (linkId === null || !linkIdSchema.safeParse(linkId).success) {
    throw new UnauthenticatedError("The request isn't signed for a link.", "link_unsigned");
  }
  const publicKey = await publicKeyFor(linkId);
  if (publicKey === null) throw noSuchLink();
  const failure = await checkSignature(publicKey, request, request.headers, now);
  if (failure === "missing") {
    throw new UnauthenticatedError("The request isn't signed for a link.", "link_unsigned");
  }
  if (failure === "stale") {
    throw new UnauthenticatedError(
      "The request's time is too far from this server's.",
      "link_stale",
    );
  }
  if (failure === "bad_signature") {
    throw new UnauthenticatedError("The request's signature doesn't match.", "link_bad_signature");
  }
  try {
    await db.linkNonce.create({
      data: {
        linkId,
        nonce: request.headers.get(LINK_HEADERS.nonce) ?? "",
        seenAt: fromInstant(now),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new UnauthenticatedError("The request was sent before.", "link_replayed");
    }
    // Unlinked since its key was looked up. A page of pictures is often on its way then, and it's no fault of Lantern's.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw noSuchLink();
    }
    throw error;
  }
  // Settings shows when the other household was last heard from. The database decides whether a minute has passed, so
  // the web server's processes share one, and a time ahead of this server's, from a clock set back since, counts as old.
  const { count } = await db.link.updateMany({
    where: {
      id: linkId,
      OR: [
        { lastContactAt: null },
        { lastContactAt: { lte: fromInstant(now.subtract({ minutes: 1 })) } },
        { lastContactAt: { gt: fromInstant(now) } },
      ],
    },
    data: { lastContactAt: fromInstant(now) },
  });
  if (count > 0) {
    await db.linkNonce.deleteMany({
      where: { seenAt: { lt: fromInstant(now.subtract({ milliseconds: NONCE_KEEP_MS })) } },
    });
  }
  return linkId;
}

/**
 * A request from a linked household, read and checked, for its route: the body read whole within 2 MB, since the
 * signature covers its bytes, then {@link verifyLinkRequest}.
 *
 * @param db - The database client.
 * @param request - The route's request.
 * @param publicKeyFor - The public key of the link it names.
 * @returns The link's id and the body's bytes.
 * @throws UnauthenticatedError as {@link verifyLinkRequest}; ValidationFailedError `too_large` for a body over 2 MB.
 * Side effects: as {@link verifyLinkRequest}.
 */
export async function readLinkedRequest(
  db: Db,
  request: Request,
  publicKeyFor: (linkId: string) => Promise<string | null>,
): Promise<{ readonly linkId: string; readonly body: Uint8Array }> {
  let body: Uint8Array;
  try {
    body = await readCappedBytes(new Response(request.body), MAX_LINKED_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      throw new ValidationFailedError("The request is too large.", "too_large");
    }
    throw error;
  }
  const url = new URL(request.url);
  const linkId = await verifyLinkRequest(
    db,
    {
      method: request.method,
      path: `${url.pathname}${url.search}`,
      headers: request.headers,
      body,
    },
    publicKeyFor,
  );
  return { linkId, body };
}

/**
 * A signed request's body read as JSON in the route's schema. The signature only proves who sent it, not that it's
 * well formed, so a body that isn't JSON or doesn't fit is the sender's mistake, a 422, rather than a 500.
 *
 * @param body - The body's bytes, from {@link readLinkedRequest}.
 * @param schema - What the route expects.
 * @returns The body, parsed.
 * @throws ValidationFailedError `invalid_push` for a body that isn't JSON or doesn't fit the schema.
 */
export function parseLinkedBody<T extends z.ZodType>(body: Uint8Array, schema: T): z.output<T> {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new ValidationFailedError("The request isn't JSON.", "invalid_push");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationFailedError("The request doesn't fit what was expected.", "invalid_push");
  }
  return parsed.data;
}
