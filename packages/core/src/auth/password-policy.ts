// password-policy.ts: what a new password must not be: one of the most common passwords, whatever its case (ASVS
// 6.2.4). Length is the schemas' (PASSWORD_LENGTH); nothing else is asked of it, so any characters are fine.

import { ValidationFailedError } from "../errors";
import { COMMON_PASSWORDS } from "./common-passwords";

// Built on first use: ten thousand strings, needed only when a password is set.
let common: ReadonlySet<string> | undefined;

/**
 * Refuses a password that is on the list of common ones, ignoring case. Checked wherever a password is chosen: setup,
 * an admin giving or resetting a login, and a person changing their own.
 *
 * @param password - The new password, as typed.
 * @throws ValidationFailedError `common_password` for one on the list.
 */
export function assertPasswordAllowed(password: string): void {
  common ??= new Set(COMMON_PASSWORDS.split("\n"));
  if (common.has(password.toLowerCase())) {
    throw new ValidationFailedError(
      "That password is one of the most common ones. Choose another.",
      "common_password",
    );
  }
}
