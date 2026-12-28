// session.ts: the user principal behind a Better Auth session cookie.

import { getDb, type Db } from "../db";
import type { Principal } from "../principal";
import { SESSION_COOKIE_NAME, getAuth, type Auth } from "./auth";
import { temporaryPasswordState } from "./temporary-password";

/**
 * Resolves the user behind the request's session cookie.
 *
 * @param headers - The request's headers; the session cookie is read from them.
 * @param auth - Returns the Better Auth instance; defaults to the shared one. A function, so that a request without
 *   a session cookie (every display, every anonymous request) never creates or touches the instance.
 * @param db - Returns the database client, for the member lookup; defaults to the shared one.
 * @returns A `user` principal, or `null` when there is no valid session or its login's generated password has expired.
 *   `memberId` and `role` are the active household member linked to the login, or `null` for a login without one,
 *   whose member is deactivated, or whose generated password is still to be changed.
 * Side effect: Better Auth extends a session nearing its refresh age, a database write.
 */
export async function principalFromSession(
  headers: Headers,
  auth: () => Auth = getAuth,
  db: () => Db = getDb,
): Promise<Principal | null> {
  if (!(headers.get("cookie") ?? "").includes(`${SESSION_COOKIE_NAME}=`)) return null;
  const result = await auth().api.getSession({ headers });
  if (result === null) return null;
  return userPrincipal(db(), result.user.id);
}

/**
 * The principal of a login that has proved itself, by a session or an app token.
 *
 * @param db - The database client.
 * @param userId - The login.
 * @returns A `user` principal, or `null` once its login's generated password has expired. `memberId` and `role` are
 *   the active household member linked to the login, or `null` for a login without one, whose member is deactivated,
 *   or whose generated password is still to be changed.
 */
export async function userPrincipal(db: Db, userId: string): Promise<Principal | null> {
  // One indexed lookup per authenticated request. Kept out of the session itself so that linking or unlinking a
  // member, a role change, or a deactivation takes effect on the next request, not at the next sign-in.
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      member: { select: { id: true, role: true, active: true } },
      temporaryPassword: { select: { expiresAt: true } },
    },
  });
  // A password the CLI generated opens a session only to change it: as a login without a member, which every household
  // route refuses, until it's changed, and not at all once its day is over (temporary-password.ts).
  const temporary = temporaryPasswordState(user?.temporaryPassword ?? null);
  if (temporary === "expired") return null;
  const member = temporary === "pending" ? null : (user?.member ?? null);
  return member?.active
    ? { kind: "user", userId, memberId: member.id, role: member.role }
    : { kind: "user", userId, memberId: null, role: null };
}
