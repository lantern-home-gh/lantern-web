// password.ts: a signed-in person changing their own password, with the current one and a new one.

// The one way to change your own password: Better Auth's own /change-password is turned off (auth.ts), so every change
// goes through Lantern's checks and its audit log (ASVS 6.2.2 and 6.2.3).

import { nowInstant, type OwnPassword, type Temporal } from "@app/shared";
import { recordAudit } from "../audit";
import { readAppToken, revokeAppTokens } from "../app-tokens/app-tokens";
import type { Db } from "../db";
import type { AttemptLimiter } from "../devices/elevation";
import { ConflictError, ForbiddenError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { dropPushSubscriptions } from "../push/subscriptions";
import { getAuth, type Auth } from "./auth";
import { passwordLimiters } from "./password-limits";
import { assertPasswordAllowed } from "./password-policy";

/**
 * Current passwords tried per login: 3 in 10 seconds self-hosted, five in 15 minutes hosted (`PASSWORD_TRIES`). The
 * route checks a password, so it needs a limit of its own, as sign-in has Better Auth's.
 */
export const passwordChangeLimiter = passwordLimiters();

export interface ChangePasswordOptions {
  readonly auth?: Auth;
  /** The current time; tests inject one. */
  readonly now?: Temporal.Instant;
  /** The per-login limiter; tests inject their own. */
  readonly limiter?: AttemptLimiter;
}

/**
 * Changes the signed-in person's password. The browser or app that asked stays signed in, and every other session and
 * app of theirs ends, so a password someone else learned stops working everywhere.
 *
 * @param db - The database.
 * @param principal - A signed-in person; never a display.
 * @param headers - The request's headers, whose session cookie names the session to keep.
 * @param input - The current password and the new one.
 * @param options - The auth instance, the time, and the limiter.
 * @throws ForbiddenError for anyone but a signed-in person, and `rate_limited` past the tries `PASSWORD_TRIES` allows
 *   (3 in 10 seconds self-hosted, five in 15 minutes hosted); ValidationFailedError `wrong_password` for a wrong
 *   current one and `common_password` for a new one on the list of common passwords; ConflictError `no_login` for a
 *   person without a password.
 * Side effects: replaces the password's hash, deletes the person's other sessions, revokes their other apps' tokens,
 * drops their other browsers' push subscriptions (all but `pushEndpoint`'s), deletes any generated password's row, and
 * records `user.change_password`.
 */
export async function changeOwnPassword(
  db: Db,
  principal: Principal,
  headers: Headers,
  input: OwnPassword,
  options: ChangePasswordOptions = {},
): Promise<void> {
  if (principal.kind !== "user") {
    throw new ForbiddenError("Only someone signed in changes their own password.");
  }
  const { userId } = principal;
  const auth = options.auth ?? getAuth();
  const context = await auth.$context;
  // "credential" is Better Auth's provider id for a password (account.ts).
  const account = await db.account.findFirst({ where: { userId, providerId: "credential" } });
  if (account?.password == null) {
    throw new ConflictError("This login has no password to change.", "no_login");
  }
  const limiter = options.limiter ?? passwordChangeLimiter();
  // Counted before the check, so a guesser is stopped whatever they guess; a right password still counts once.
  if (!limiter.allow(userId, options.now ?? nowInstant())) {
    throw new ForbiddenError("Too many attempts; wait a little, then try again.", "rate_limited");
  }
  if (
    !(await context.password.verify({ hash: account.password, password: input.currentPassword }))
  ) {
    throw new ValidationFailedError("The current password is wrong.", "wrong_password");
  }
  assertPasswordAllowed(input.newPassword);
  const hash = await context.password.hash(input.newPassword);
  const session = await auth.api.getSession({ headers });
  const keep = session?.session.token ?? "";
  await db.$transaction(async (tx) => {
    await tx.account.update({ where: { id: account.id }, data: { password: hash } });
    await tx.session.deleteMany({ where: { userId, token: { not: keep } } });
    // The person's apps too, but for the one that asked, if an app did.
    await revokeAppTokens(tx, userId, readAppToken(headers));
    // And their browsers' notifications, but for this one's (#1352).
    await dropPushSubscriptions(tx, userId, input.pushEndpoint);
    // A password the CLI generated has done its job (temporary-password.ts).
    await tx.temporaryPassword.deleteMany({ where: { userId } });
    await recordAudit(tx, {
      principal,
      action: "user.change_password",
      entity: "user",
      entityId: userId,
    });
  });
}
