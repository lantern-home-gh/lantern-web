// temporary-password.ts: a password the operator's lantern-admin CLI generated, which may be used only to choose a new
// one, and only for a day (ASVS 6.4.1, docs/decisions/909-temporary-password.md).

import { Temporal, nowInstant } from "@app/shared";
import type { Db } from "../db";
import { toInstant } from "../db/dates";

/** How long a generated password works: long enough to pass on by phone, short enough not to linger in a terminal. */
export const TEMPORARY_PASSWORD_HOURS = 24;

/** Where a login stands: no generated password, one still to be changed, or one past its day. */
export type TemporaryPasswordState = "none" | "pending" | "expired";

/**
 * Where a login's generated password stands, from its row.
 *
 * @param row - The login's `temporary_password` row, or null for none.
 * @param now - The current time.
 * @returns The state.
 */
export function temporaryPasswordState(
  row: { readonly expiresAt: Date } | null,
  now: Temporal.Instant = nowInstant(),
): TemporaryPasswordState {
  if (row === null) return "none";
  return Temporal.Instant.compare(toInstant(row.expiresAt), now) > 0 ? "pending" : "expired";
}

/**
 * Whether the login must choose a new password before anything else: it signed in with one the CLI generated.
 *
 * @param db - The database.
 * @param userId - The login.
 * @returns True while a generated password is pending.
 */
export async function passwordChangeRequired(db: Db, userId: string): Promise<boolean> {
  const row = await db.temporaryPassword.findUnique({ where: { userId } });
  return temporaryPasswordState(row) === "pending";
}
