// ids.ts: UUIDv7s minted in the browser (SPEC Section 5), so an event created offline has its id before the server
// sees it, and later changes queued behind it can name it. The server's own generator is packages/core/src/ids.ts.

import { nowInstant } from "./temporal";

/**
 * A new UUIDv7: 48 bits of Unix milliseconds, the version and variant bits, and 74 random bits. `getRandomValues`,
 * not `randomUUID`: a plain-HTTP LAN address isn't a secure context.
 *
 * @returns The id in its canonical lowercase form.
 */
export function newUuidv7(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let now = nowInstant().epochMilliseconds;
  // The timestamp takes the first six bytes, most significant first.
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = now % 256;
    now = Math.floor(now / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
