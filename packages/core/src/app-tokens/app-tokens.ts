// app-tokens.ts: the mobile app's sign-ins: a token made from a login's password, the user principal it stands for on
// every request, and a person's own list of them, each revoked from More or ended when the password changes.

// A browser keeps a session cookie; the app keeps a token instead, sent as `Authorization: Bearer`, since a cookie
// across the app's own origin and the household's server is fragile in a WebView and a phone's sign-in should outlast a
// browser session. Each token is 256 random bits, stored as its SHA-256 as a display's is, and looked up on every
// request, so a revocation takes effect at once.

import {
  APP_TOKEN_PREFIX,
  Temporal,
  nowInstant,
  type AppToken,
  type AppTokenCreated,
  type AppTokenRequest,
} from "@app/shared";
import { recordAudit } from "../audit";
import { getAuth, type Auth } from "../auth/auth";
import { passwordLimiters } from "../auth/password-limits";
import { userPrincipal } from "../auth/session";
import { temporaryPasswordState } from "../auth/temporary-password";
import { randomToken, sha256Hex } from "../crypto";
import { getDb, type Db, type Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ForbiddenError, UnauthenticatedError } from "../errors";
import type { AppToken as AppTokenRow } from "../generated/prisma/client";
import type { Principal } from "../principal";

/** How long after the last write `last_seen_at` is left alone, so an app polling doesn't write on every request. */
const LAST_SEEN_RESOLUTION = Temporal.Duration.from({ minutes: 1 });

/**
 * Sign-ins allowed per email, as a password change allows: 3 in 10 seconds self-hosted, five in 15 minutes hosted
 * (`PASSWORD_TRIES`). The route checks a password outside Better Auth, so it needs a limit of its own, as sign-in has
 * Better Auth's.
 */
export const appSignInLimiter = passwordLimiters();

/** Checked when an email has no password, so a wrong email takes as long as a wrong password. Made on first use. */
let dummyHash: Promise<string> | null = null;

export interface AppSignInOptions {
  readonly auth?: Auth;
  /** The current time; tests inject one. */
  readonly now?: Temporal.Instant;
  /** The per-email limiter; tests inject their own. */
  readonly limiter?: AttemptLimiter;
}

/**
 * Signs the app in: checks the login's password and makes a token for this phone.
 *
 * @param db - The database.
 * @param input - The email, the password, and what the app calls the phone.
 * @param options - The auth instance, the time, and the limiter.
 * @returns The new sign-in with its token, which is never shown again.
 * @throws ForbiddenError `rate_limited` past the tries `PASSWORD_TRIES` allows an email (3 in 10 seconds self-hosted,
 *   five in 15 minutes hosted), and `password_change_required` while the login's password is one the operator's CLI
 *   generated (it's changed in a browser first);
 *   UnauthenticatedError `invalid_credentials` for an unknown email or a wrong password, and `password_expired` once a
 *   generated password's day is over.
 * Side effects: writes an `app_token` row and records `app_token.create`.
 */
export async function createAppToken(
  db: Db,
  input: AppTokenRequest,
  options: AppSignInOptions = {},
): Promise<AppTokenCreated> {
  const email = input.email.trim().toLowerCase();
  const limiter = options.limiter ?? appSignInLimiter();
  // Counted before the check, so a guesser is stopped whatever they guess; a right password still counts once.
  if (!limiter.allow(email, options.now ?? nowInstant())) {
    throw new ForbiddenError("Too many attempts; wait a little, then try again.", "rate_limited");
  }
  const context = await (options.auth ?? getAuth()).$context;
  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      // "credential" is Better Auth's provider id for a password (auth/account.ts).
      accounts: { where: { providerId: "credential" }, select: { password: true } },
      temporaryPassword: { select: { expiresAt: true } },
    },
  });
  const hash = user?.accounts[0]?.password ?? null;
  dummyHash ??= context.password.hash(randomToken());
  const valid = await context.password.verify({
    hash: hash ?? (await dummyHash),
    password: input.password,
  });
  if (user === null || hash === null || !valid) {
    throw new UnauthenticatedError("The email or password is wrong.", "invalid_credentials");
  }
  const temporary = temporaryPasswordState(user.temporaryPassword);
  if (temporary === "expired") {
    throw new UnauthenticatedError("This password has expired.", "password_expired");
  }
  if (temporary === "pending") {
    throw new ForbiddenError(
      "Choose your own password in a browser first.",
      "password_change_required",
    );
  }
  const token = `${APP_TOKEN_PREFIX}${randomToken()}`;
  const principal = (await userPrincipal(db, user.id)) ?? "system";
  return db.$transaction(async (tx) => {
    const row = await tx.appToken.create({
      data: { userId: user.id, name: input.name, tokenHash: sha256Hex(token) },
    });
    await recordAudit(tx, {
      principal,
      action: "app_token.create",
      entity: "app_token",
      entityId: row.id,
      diff: { name: row.name },
    });
    return { ...toAppToken(row), token };
  });
}

/**
 * The app token in a request's `Authorization` header.
 *
 * @param headers - The request headers.
 * @returns The token, or `null` without a bearer token that looks like an app's.
 */
export function readAppToken(headers: Headers): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "");
  const token = match?.[1] ?? null;
  return token?.startsWith(APP_TOKEN_PREFIX) === true ? token : null;
}

/**
 * The principal of a request carrying an app token.
 *
 * @param headers - The request headers.
 * @param db - The database client; defaults to the shared one.
 * @returns The login's `user` principal, as a session gives it, or `null` without a token, for an unknown or revoked
 *   one, or once the login's generated password has expired.
 * Side effects: updates `last_seen_at`, at most once a minute.
 */
export async function principalFromAppToken(
  headers: Headers,
  db: () => Db = getDb,
): Promise<Principal | null> {
  const token = readAppToken(headers);
  if (token === null) return null;
  const row = await db().appToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
  if (row === null) return null;
  if (row.revokedAt !== null) return null;
  const now = nowInstant();
  const seen = row.lastSeenAt === null ? null : toInstant(row.lastSeenAt);
  if (seen === null || Temporal.Instant.compare(seen.add(LAST_SEEN_RESOLUTION), now) < 0) {
    await db().appToken.update({ where: { id: row.id }, data: { lastSeenAt: fromInstant(now) } });
  }
  return userPrincipal(db(), row.userId);
}

/**
 * The signed-in person's own app sign-ins.
 *
 * @param db - The database.
 * @param principal - A signed-in person; never a display.
 * @returns The unrevoked ones, newest first.
 * @throws ForbiddenError for anyone but a signed-in person.
 */
export async function listOwnAppTokens(db: Db, principal: Principal): Promise<AppToken[]> {
  const userId = ownUser(principal);
  const rows = await db.appToken.findMany({
    where: { userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toAppToken);
}

/**
 * Signs one of the person's apps out; the app's own sign-out uses it too. Revoking one already revoked, or one that
 * isn't theirs, changes nothing, so a retry never fails.
 *
 * @param db - The database.
 * @param principal - A signed-in person; never a display.
 * @param id - The sign-in's id.
 * @throws ForbiddenError for anyone but a signed-in person.
 * Side effects: sets `revoked_at` and records `app_token.revoke`, when it was live.
 */
export async function revokeOwnAppToken(db: Db, principal: Principal, id: string): Promise<void> {
  const userId = ownUser(principal);
  await db.$transaction(async (tx) => {
    const { count } = await tx.appToken.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: fromInstant(nowInstant()) },
    });
    if (count === 0) return;
    await recordAudit(tx, {
      principal,
      action: "app_token.revoke",
      entity: "app_token",
      entityId: id,
    });
  });
}

/**
 * Signs every app of a login out, as its browsers' sessions end: on a new password, an admin's reset, or the member's
 * deactivation.
 *
 * @param tx - The transaction the change runs in.
 * @param userId - The login.
 * @param keep - A token to leave signed in: the app that changed its own password.
 * Side effects: sets `revoked_at` on the login's live tokens.
 */
export async function revokeAppTokens(
  tx: Tx,
  userId: string,
  keep: string | null = null,
): Promise<void> {
  await tx.appToken.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(keep === null ? {} : { tokenHash: { not: sha256Hex(keep) } }),
    },
    data: { revokedAt: fromInstant(nowInstant()) },
  });
}

/**
 * The login behind a principal that may manage its own app sign-ins.
 *
 * @param principal - The caller.
 * @returns Its user id.
 * @throws ForbiddenError for a display or anyone not signed in.
 */
function ownUser(principal: Principal): string {
  if (principal.kind !== "user") {
    throw new ForbiddenError("Only someone signed in manages their own apps.");
  }
  return principal.userId;
}

/**
 * The wire form of a row.
 *
 * @param row - The row.
 * @returns The sign-in, without its hash.
 */
function toAppToken(row: AppTokenRow): AppToken {
  return {
    id: row.id,
    name: row.name,
    createdAt: toInstant(row.createdAt),
    lastSeenAt: row.lastSeenAt === null ? null : toInstant(row.lastSeenAt),
  };
}
