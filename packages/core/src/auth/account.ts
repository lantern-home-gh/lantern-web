// account.ts: creating accounts and reading the signed-in user.

// Public sign-up is disabled (SPEC Section 10), so every account is created here, by first-run setup (setup/setup.ts)
// or an admin (members/members.ts), through Better Auth's internal adapter.

import { PASSWORD_LENGTH } from "@app/shared";
import { runWithTransaction } from "@better-auth/core/context";
import type { Db } from "../db";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { getAuth, type Auth } from "./auth";
import { assertPasswordAllowed } from "./password-policy";

/** What a new account needs. */
export interface NewAccount {
  readonly email: string;
  readonly name: string;
  readonly password: string;
}

/** The account fields the app shows. */
export interface AccountUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
}

/**
 * Creates an email-and-password account the person can sign in with. The user row and its credential are written in
 * one transaction, so a failure leaves no user without a password.
 *
 * @param input - Email (stored lower-cased), display name, and password.
 * @param auth - The Better Auth instance; defaults to the shared one.
 * @returns The new user.
 * @throws ValidationFailedError for a blank name, a password outside `PASSWORD_LENGTH` (from `@app/shared`), or a
 *   common one (`common_password`, password-policy.ts). Better Auth's own email check is not applied, so validate the
 *   email with the shared schema at the boundary.
 * @throws ConflictError (`email_taken`) when an account with that email exists.
 * Side effect: writes the `user` and `account` rows.
 */
export async function createAccount(
  input: NewAccount,
  auth: Auth = getAuth(),
): Promise<AccountUser> {
  const name = input.name.trim();
  if (name === "") throw new ValidationFailedError("A name is required.");
  if (input.password.length < PASSWORD_LENGTH.min || input.password.length > PASSWORD_LENGTH.max) {
    throw new ValidationFailedError(
      `The password must be between ${String(PASSWORD_LENGTH.min)} and ${String(PASSWORD_LENGTH.max)} characters.`,
    );
  }
  assertPasswordAllowed(input.password);
  const email = input.email.trim().toLowerCase();
  const context = await auth.$context;
  // Hashed outside the transaction: scrypt takes tens of milliseconds, no reason to hold a connection meanwhile.
  const hash = await context.password.hash(input.password);

  return runWithTransaction(context.adapter, async () => {
    if ((await context.internalAdapter.findUserByEmail(email)) !== null) {
      throw new ConflictError("An account with this email already exists.", "email_taken");
    }
    // "admin" is Better Auth's provisioning method for an account created on someone's behalf, the one its admin
    // plugin uses; it reaches any `validateUserInfo` hook as such.
    const user = await context.internalAdapter.createUser(
      { email, name, emailVerified: false },
      { method: "admin" },
    );
    // "credential" is Better Auth's provider id for a password; the account id doubles as the user id, as its own
    // sign-up does.
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    });
    return { id: user.id, email: user.email, name: user.name };
  });
}

/**
 * Reads the signed-in user's account.
 *
 * @param db - The database client.
 * @param userId - The user's id, from the principal.
 * @returns The user.
 * @throws NotFoundError when the user no longer exists (deleted after the session was issued).
 */
export async function getAccountUser(db: Db, userId: string): Promise<AccountUser> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  });
  if (user === null) throw new NotFoundError("This account no longer exists.");
  return user;
}
