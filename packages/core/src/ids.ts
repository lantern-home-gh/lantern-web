// ids.ts: UUIDv7 generation (SPEC Section 5): ids made in the application, time-ordered so indexes stay compact and
// offline clients can mint them before the server sees the write.

import { nowInstant } from "@app/shared";
import { randomBytes } from "node:crypto";

/**
 * A new UUIDv7: 48 bits of Unix milliseconds, the version and variant bits, and 74 random bits.
 *
 * @returns The id in its canonical lowercase form.
 */
export function uuidv7(): string {
  const bytes = randomBytes(16);
  const now = BigInt(nowInstant().epochMilliseconds);
  // The timestamp takes the first six bytes, most significant first.
  for (let i = 0; i < 6; i += 1) {
    bytes[5 - i] = Number((now >> BigInt(8 * i)) & 0xffn);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
