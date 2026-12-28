// pin.ts: hashing and checking members' PINs (SPEC Section 10). A 4 to 6 digit PIN has at most a million values, so any
// hash can be brute-forced offline; the hash only keeps a database dump from revealing PINs outright.

// Lockout after failed attempts (#60) is what protects PIN entry.

import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";

/**
 * `crypto.scrypt` as a promise; `util.promisify` loses the overload that takes options.
 *
 * @param password - The PIN.
 * @param salt - The salt.
 * @param length - Key length in bytes.
 * @param options - Cost parameters.
 * @returns The derived key.
 */
function scrypt(
  password: string,
  salt: Buffer,
  length: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, length, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

// scrypt parameters: 16 MiB of memory and a few tens of milliseconds per hash, so a dump still costs something to
// crack, without making PIN entry on a display feel slow.
const PARAMS = { N: 16384, r: 8, p: 1 } as const;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

/**
 * Hashes a PIN with scrypt under a fresh random salt.
 *
 * @param pin - The digits.
 * @returns `scrypt$N$r$p$<salt>$<hash>`, salt and hash base64url, self-describing so the parameters can change later.
 */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scrypt(pin, salt, KEY_BYTES, PARAMS);
  return [
    "scrypt",
    String(PARAMS.N),
    String(PARAMS.r),
    String(PARAMS.p),
    salt.toString("base64url"),
    hash.toString("base64url"),
  ].join("$");
}

/**
 * Checks a PIN against a stored hash.
 *
 * @param pin - The digits entered.
 * @param stored - What {@link hashPin} produced.
 * @returns True when the PIN matches; false for a wrong PIN or an unreadable stored value.
 */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (
    scheme !== "scrypt" ||
    n === undefined ||
    r === undefined ||
    p === undefined ||
    salt === undefined ||
    hash === undefined
  ) {
    return false;
  }
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(pin, Buffer.from(salt, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(actual, expected);
}
