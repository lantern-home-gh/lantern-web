// media-tickets.ts: short-lived signed tickets that let the mobile app's images load Lantern's media, since an <img>
// can't send the app's bearer token.

// A ticket is `<app token id>.<expiry, Unix seconds>.<HMAC-SHA256 of both>`, under a key derived from APP_SECRET_KEY
// for this purpose alone. It proves nothing beyond "this app token asked, until then": it opens media only (the route
// that accepts it), and the token must still be live, so signing the phone out, a new password, or a deactivation ends
// every ticket it was given at once. It sits in image addresses, which logs may keep; that's why it's short-lived and
// reaches nothing but media (docs/decisions/979-app-bundle.md).

import { createHmac } from "node:crypto";
import { nowInstant, Temporal, type MediaTicket } from "@app/shared";
import { userPrincipal } from "../auth/session";
import { deriveKey, secretsEqual, sha256Hex } from "../crypto";
import type { Db } from "../db";
import { ForbiddenError, UnauthenticatedError } from "../errors";
import type { Principal } from "../principal";
import { readAppToken } from "./app-tokens";

/** How long a ticket opens media; the app asks for the next one before then. */
export const MEDIA_TICKET_HOURS = 24;

const KEY_PURPOSE = "media-ticket";

export interface MediaTicketOptions {
  /** `APP_SECRET_KEY`; tests pass their own. */
  readonly secret?: string;
  /** The current time; tests inject one. */
  readonly now?: Temporal.Instant;
}

/**
 * The signature over a ticket's token and expiry.
 *
 * @param secret - `APP_SECRET_KEY`.
 * @param payload - `<token id>.<expiry>`.
 * @returns Base64url.
 */
function sign(secret: string, payload: string): string {
  return createHmac("sha256", deriveKey(secret, KEY_PURPOSE)).update(payload).digest("base64url");
}

/**
 * Gives the app that asks a ticket for media.
 *
 * @param db - The database.
 * @param headers - The request's headers, whose bearer token is the app's.
 * @param options - The secret and the time.
 * @returns The ticket and when it stops working.
 * @throws ForbiddenError `app_token_required` for a request without an app token (a browser's images send its cookie);
 *   UnauthenticatedError for a token unknown or revoked.
 */
export async function createMediaTicket(
  db: Db,
  headers: Headers,
  options: MediaTicketOptions = {},
): Promise<MediaTicket> {
  const token = readAppToken(headers);
  if (token === null) {
    throw new ForbiddenError("Only the Lantern app needs a media ticket.", "app_token_required");
  }
  const row = await db.appToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
  // A missing row and a revoked one are the same to the app: it's signed out.
  if (row === null) throw new UnauthenticatedError("This app is signed out.");
  if (row.revokedAt !== null) throw new UnauthenticatedError("This app is signed out.");
  // Whole seconds, so the expiry in the ticket is the one returned.
  const seconds = Math.floor(
    (options.now ?? nowInstant()).add({ hours: MEDIA_TICKET_HOURS }).epochMilliseconds / 1000,
  );
  const expiresAt = Temporal.Instant.fromEpochMilliseconds(seconds * 1000);
  const payload = `${row.id}.${String(seconds)}`;
  const secret = options.secret ?? process.env.APP_SECRET_KEY ?? "";
  return { ticket: `${payload}.${sign(secret, payload)}`, expiresAt };
}

/**
 * The principal a media ticket stands for.
 *
 * @param db - The database.
 * @param ticket - The `ticket` query parameter.
 * @param options - The secret and the time.
 * @returns The app token's login, as a session would give it, or `null` for a ticket malformed, forged, expired, or
 *   whose token is revoked. Only the media route calls it.
 */
export async function principalFromMediaTicket(
  db: Db,
  ticket: string,
  options: MediaTicketOptions = {},
): Promise<Principal | null> {
  const [tokenId, expiry, signature, ...rest] = ticket.split(".");
  if (tokenId === undefined || expiry === undefined || signature === undefined || rest.length > 0) {
    return null;
  }
  if (!/^\d+$/.test(expiry)) return null;
  const secret = options.secret ?? process.env.APP_SECRET_KEY ?? "";
  // SECURITY: the signature is checked before the database is asked anything, and in constant time.
  if (!secretsEqual(signature, sign(secret, `${tokenId}.${expiry}`))) return null;
  const expiresAt = Temporal.Instant.fromEpochMilliseconds(Number(expiry) * 1000);
  if (Temporal.Instant.compare(expiresAt, options.now ?? nowInstant()) <= 0) return null;
  const row = await db.appToken.findUnique({ where: { id: tokenId } });
  if (row === null) return null;
  if (row.revokedAt !== null) return null;
  return userPrincipal(db, row.userId);
}
