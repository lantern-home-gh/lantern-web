// auth.ts: Better Auth for people's accounts: email and password sessions, public sign-up disabled, host-only cookies,
// and rate limiting keyed on the client IP behind the trusted proxy (SPEC Section 10).

// Displays are not users; they get their own credential.

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { getDb, type Db } from "../db";
import { temporaryPasswordState } from "./temporary-password";

/** What the auth settings are read from. The web and worker processes pass `process.env`; tests pass their own. */
export interface AuthEnv {
  readonly APP_BASE_URL?: string | undefined;
  readonly APP_SECRET_KEY?: string | undefined;
  readonly APP_TRUST_PROXY?: string | undefined;
  // So `process.env`, which has only an index signature, is assignable without a cast.
  readonly [other: string]: string | undefined;
}

/** The session cookie's name under `cookiePrefix`; HTTPS adds the `__Secure-` prefix. */
export const SESSION_COOKIE_NAME = "lantern.session_token";

/**
 * Builds the Better Auth options from the environment.
 *
 * @param env - The settings.
 * @returns The options, without the database.
 * @throws Error if `APP_BASE_URL` isn't an http(s) URL or `APP_SECRET_KEY` is shorter than 32 characters.
 */
export function authOptions(env: AuthEnv): Omit<BetterAuthOptions, "database"> {
  const baseURL = readBaseUrl(env.APP_BASE_URL);
  const secret = env.APP_SECRET_KEY ?? "";
  if (secret.length < 32) {
    throw new Error("APP_SECRET_KEY must be at least 32 characters; see .env.example.");
  }
  const trustedProxies = (env.APP_TRUST_PROXY ?? "")
    .split(",")
    .map((cidr) => cidr.trim())
    .filter((cidr) => cidr !== "");

  return {
    appName: "Lantern",
    // Static: the public URL from the settings, never inferred from request headers (SPEC Section 11.1).
    baseURL: baseURL.href,
    secret,
    // Admins create accounts (SPEC Section 10); nobody signs up.
    emailAndPassword: { enabled: true, disableSignUp: true },
    // A person changes their own password through PUT /api/v1/me/password, which checks Lantern's password policy and
    // audits it (password.ts); Better Auth's own endpoint would skip both, so it answers 404.
    disabledPaths: ["/change-password"],
    // On by default only in production; Lantern wants it everywhere, including tests. In-memory storage is enough for
    // the single web process.
    rateLimit: { enabled: true, storage: "memory" },
    // Off by default, but the telemetry package is installed, and SPEC Section 9 forbids it, so say so.
    telemetry: { enabled: false },
    advanced: {
      // SESSION_COOKIE_NAME follows from it.
      cookiePrefix: "lantern",
      // Secure whenever the public URL is HTTPS, rather than whenever NODE_ENV is production: the local stack is
      // http://localhost and must still sign in.
      useSecureCookies: baseURL.protocol === "https:",
      // No crossSubDomainCookies, so no Domain attribute: prod and dev on sibling subdomains never share a session
      // (SPEC Section 10).
      ipAddress: {
        // Only X-Forwarded-For is read, and only through the trusted proxies: with none configured, Better Auth would
        // still trust a single-value header, which a direct client can forge, so the header is ignored altogether
        // and requests are rate-limited as one client.
        ipAddressHeaders: trustedProxies.length > 0 ? ["x-forwarded-for"] : [],
        trustedProxies,
      },
      // Better Auth checks the live schema against its model when it starts, and refuses auth requests on a
      // mismatch. Left on; `auth check` in the test suite catches drift before a deploy does.
      database: { validateSchema: true },
    },
  };
}

/**
 * What follows a successful sign-in, as a Better Auth after-hook on `/sign-in/email`.
 *
 * - The session the browser already had ends, whoever's it was (ASVS 7.2.4, #910). Better Auth makes the new session
 *   and sets its cookie, but leaves the old row valid until it expires, so a token copied before a sign-in on a shared
 *   computer would keep working.
 * - A password the CLI generated more than a day ago no longer signs in (ASVS 6.4.1, #909): the new session is deleted
 *   and the answer is 401 `PASSWORD_EXPIRED`. Checked after the password, so only someone who knows it learns that it
 *   expired.
 *
 * @param db - The database, for the generated password's row.
 * @returns The hook.
 * Side effects: deletes the previous session's row, and the new one for an expired password.
 */
function afterSignIn(db: Db) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== "/sign-in/email") return;
    const fresh = ctx.context.newSession;
    if (fresh == null) return;
    const previous = await ctx.getSignedCookie(
      ctx.context.authCookies.sessionToken.name,
      ctx.context.secret,
    );
    if (typeof previous === "string" && previous !== "" && previous !== fresh.session.token) {
      await ctx.context.internalAdapter.deleteSession(previous);
    }
    const temporary = await db.temporaryPassword.findUnique({ where: { userId: fresh.user.id } });
    if (temporaryPasswordState(temporary) === "expired") {
      await ctx.context.internalAdapter.deleteSession(fresh.session.token);
      throw new APIError("UNAUTHORIZED", {
        message: "This password has expired. Ask whoever runs Lantern for a new one.",
        code: "PASSWORD_EXPIRED",
      });
    }
  });
}

/**
 * Creates a Better Auth instance on a database client.
 *
 * @param db - The Prisma client.
 * @param env - The settings; defaults to `process.env`.
 * @returns The instance: `auth.handler` for the route, `auth.api` for server calls.
 * @throws Error for invalid settings, see {@link authOptions}.
 */
export function createAuth(db: Db, env: AuthEnv = process.env) {
  return betterAuth({
    ...authOptions(env),
    hooks: { after: afterSignIn(db) },
    // Transactions on: Better Auth runs sign-up and account creation (account.ts) inside one, and the adapter's
    // default runs the statements one by one instead.
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
  });
}

/** The instance type, for route handlers and resolvers. */
export type Auth = ReturnType<typeof createAuth>;

let shared: Auth | undefined;

/**
 * The process-wide Better Auth instance, on the shared database client, created on first use.
 *
 * @returns The instance.
 * @throws Error for invalid settings or a missing `DATABASE_URL`.
 */
export function getAuth(): Auth {
  shared ??= createAuth(getDb());
  return shared;
}

/**
 * Parses the public URL.
 *
 * @param value - `APP_BASE_URL`.
 * @returns The URL.
 * @throws Error when it is missing or not http(s).
 */
function readBaseUrl(value: string | undefined): URL {
  if (value === undefined || value === "" || !URL.canParse(value)) {
    throw new Error(
      "APP_BASE_URL must be the public URL, such as https://lantern.example.com; see .env.example.",
    );
  }
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("APP_BASE_URL must start with https:// or http://.");
  }
  return url;
}
