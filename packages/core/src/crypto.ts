// crypto.ts: the primitives behind secrets at rest and secret comparison (SPEC Section 10): keys derived from
// APP_SECRET_KEY, authenticated encryption for stored tokens and credentials, hashing, and constant-time equality.

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/** The encrypted form's version tag; a future algorithm change gets a new one and keeps decrypting old values. */
const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
/** GCM's full 16-byte tag: a shorter one would be accepted by Node and weaken the check. */
const TAG_BYTES = 16;

/**
 * Derives a key for one purpose from the application secret, so the secret itself is never used directly and keys
 * for different purposes (setup token, feed URLs, provider credentials) never coincide.
 *
 * @param secret - `APP_SECRET_KEY`.
 * @param purpose - A short label naming what the key encrypts, such as `setup-token`.
 * @returns 32 key bytes (HKDF-SHA256).
 * @throws Error for an empty secret or purpose.
 */
export function deriveKey(secret: string, purpose: string): Buffer {
  if (secret === "") throw new Error("APP_SECRET_KEY is not set; see .env.example.");
  if (purpose === "") throw new Error("A key purpose is required.");
  return Buffer.from(hkdfSync("sha256", secret, "lantern", purpose, 32));
}

/**
 * Encrypts a secret with AES-256-GCM under a fresh random nonce.
 *
 * @param key - From {@link deriveKey}.
 * @param plaintext - The secret.
 * @returns `v1.<nonce>.<ciphertext>.<tag>`, each part base64url, safe for a text column.
 */
export function encryptSecret(key: Buffer, plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, iv, ciphertext, cipher.getAuthTag()]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/**
 * Thrown by {@link decryptSecret} when a well-formed value fails its GCM tag: it was encrypted under another key (a
 * database restored under a new `APP_SECRET_KEY`) or tampered with. Decrypting is local, so this is never transient;
 * callers that can make a new secret in its place tell it from every other failure by its class (#1938).
 */
export class SecretKeyMismatchError extends Error {
  /**
   * Makes the error.
   *
   * @param message - Why, never the value.
   */
  constructor(message = "The encrypted value can't be decrypted with this key.") {
    super(message);
    this.name = "SecretKeyMismatchError";
  }
}

/**
 * Decrypts what {@link encryptSecret} produced.
 *
 * @param key - The same key.
 * @param encoded - The stored value.
 * @returns The secret.
 * @throws Error when the value is malformed; {@link SecretKeyMismatchError} when it was encrypted under another key or
 *   tampered with (the GCM tag fails). The message never includes the value.
 */
export function decryptSecret(key: Buffer, encoded: string): string {
  const [version, iv, ciphertext, tag, ...rest] = encoded.split(".");
  if (
    version !== VERSION ||
    iv === undefined ||
    ciphertext === undefined ||
    tag === undefined ||
    rest.length > 0
  ) {
    throw new Error("The encrypted value is malformed.");
  }
  // NOTE: the shape is checked here, outside the try, so a value that's broken (a bad IV or tag length, characters
  // outside base64url) is a plain error and never a SecretKeyMismatchError, which callers may replace a key over
  // (#1942). `authTagLength` also stops Node accepting a shortened tag, which Bun already refuses.
  const ivBytes = base64urlBytes(iv);
  const tagBytes = base64urlBytes(tag);
  const ciphertextBytes = base64urlBytes(ciphertext);
  if (ivBytes?.length !== IV_BYTES || tagBytes?.length !== TAG_BYTES || ciphertextBytes === null) {
    throw new Error("The encrypted value is malformed.");
  }
  const decipher = createDecipheriv(ALGORITHM, key, ivBytes, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tagBytes);
  try {
    return Buffer.concat([decipher.update(ciphertextBytes), decipher.final()]).toString("utf8");
  } catch {
    // Only the GCM tag failing reaches here: the value was sealed under another key, or tampered with.
    throw new SecretKeyMismatchError();
  }
}

/**
 * One part of a stored value as bytes, or null when it holds anything but base64url's characters.
 *
 * @param part - The part.
 * @returns The bytes, or null.
 */
function base64urlBytes(part: string): Buffer | null {
  return /^[A-Za-z0-9_-]*$/u.test(part) ? Buffer.from(part, "base64url") : null;
}

/**
 * SHA-256 of a text, for storing a token in a form that can be checked but not used.
 *
 * @param text - The token.
 * @returns 64 hex characters.
 */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Compares two secrets without leaking, through timing, how many leading characters match. Both sides are hashed
 * first, so unequal lengths don't short-circuit either.
 *
 * @param a - One secret.
 * @param b - The other.
 * @returns True when they are the same string.
 */
export function secretsEqual(a: string, b: string): boolean {
  return timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
}

/**
 * A random token.
 *
 * @param bytes - Entropy in bytes; defaults to 32.
 * @returns Lower-case hex, twice as many characters.
 */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}
