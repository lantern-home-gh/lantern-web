// session-gate.ts: the proxy's rule for the app: a page under /app with no session cookie goes to /login.

// A convenience, not a check: the cookie's presence is all that is looked at, and every API call behind the page
// verifies the session itself (SPEC Section 10).

import { SESSION_COOKIE_NAME } from "@app/core";

/**
 * Whether a page is part of the app, which needs a signed-in person.
 *
 * @param pathname - The request path.
 * @returns True for `/app` and everything under it.
 */
export function pageNeedsSession(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/");
}

/**
 * Whether the request carries Better Auth's session cookie, under either of its names (the `__Secure-` prefix is
 * added over HTTPS).
 *
 * @param cookieHeader - The `Cookie` header, or `null` without one.
 * @returns True when the cookie is present; its validity is not checked here.
 */
export function hasSessionCookie(cookieHeader: string | null): boolean {
  if (cookieHeader === null) return false;
  return cookieHeader.split(";").some((part) => {
    const name = part.trim().split("=")[0];
    return name === SESSION_COOKIE_NAME || name === `__Secure-${SESSION_COOKIE_NAME}`;
  });
}
