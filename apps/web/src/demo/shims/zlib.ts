// zlib.ts: the demo's node:zlib: what the placeholder photos call of it (images/placeholder.ts), on fflate.

/* eslint-disable no-bitwise -- CRC-32 is bit arithmetic */

import { Buffer } from "buffer";
import { zlibSync } from "fflate";

/**
 * Deflates bytes in zlib's format, as Node's `deflateSync` does.
 *
 * @param data - The bytes.
 * @returns The compressed bytes.
 */
export function deflateSync(data: Uint8Array): Buffer {
  return Buffer.from(zlibSync(data));
}

/** CRC-32's table, made once. */
const TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

/**
 * CRC-32, as PNG's chunks use it.
 *
 * @param data - The bytes.
 * @param initial - A CRC to continue from.
 * @returns The CRC.
 */
export function crc32(data: Uint8Array | string, initial = 0): number {
  const input = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let crc = (initial ^ 0xff_ff_ff_ff) >>> 0;
  for (const byte of input) crc = ((TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)) >>> 0;
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}
