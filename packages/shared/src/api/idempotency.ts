// idempotency.ts: the Idempotency-Key convention on the wire (SPEC Section 7): the header, its shape, how long the
// server remembers a key, and the key generator the client uses.

import * as z from "zod";

/** The request header that carries the key. */
export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

/** How long the server keeps a key's outcome. */
export const IDEMPOTENCY_TTL_DAYS = 7;

/** A key: anything short and printable; the client sends random hex. */
export const idempotencyKeySchema = z.string().min(1).max(200);

/**
 * A fresh key, made once when a mutation is first made and sent again on every retry of it (SPEC Section 4.5).
 * `getRandomValues`, not `randomUUID`: a plain-HTTP LAN address isn't a secure context.
 *
 * @returns 32 hex characters.
 */
export function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
