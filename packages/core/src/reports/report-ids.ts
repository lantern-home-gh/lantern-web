// report-ids.ts: a person as usage and error reports name them: their login's id, or a display's device id, hashed
// under a key derived from APP_SECRET_KEY.

// TEL-2 (#1871, SPEC Section 6.21). The same person is the same id in every report from their household, so Umami can
// count people and follow a journey, but nobody without the household's secret can tell whose it is, or match it to
// the same person on another install, whose secret differs. The key has a purpose of its own, so it never coincides
// with the keys that encrypt credentials or sign feeds.
import { createHmac } from "node:crypto";
import { deriveKey } from "../crypto";

/** The key's purpose, for `deriveKey`. */
const KEY_PURPOSE = "report-person";

/**
 * A person's id as reports carry it: HMAC-SHA256 of the login's id (or a display's device id) under the reports' key.
 *
 * @param id - The login's id, or the display's device id.
 * @param secret - The application secret; `APP_SECRET_KEY` by default.
 * @returns 64 hex characters, the same for the same id under the same secret.
 * @throws Error for an empty secret, as `deriveKey` does.
 */
export function reportPersonId(id: string, secret = process.env.APP_SECRET_KEY ?? ""): string {
  return createHmac("sha256", deriveKey(secret, KEY_PURPOSE)).update(id).digest("hex");
}
