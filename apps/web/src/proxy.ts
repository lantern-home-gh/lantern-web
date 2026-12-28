// proxy.ts: Next.js's request proxy, run before every matching request: until first-run setup has run, pages redirect
// to /setup, and the app (/app) redirects to /login without a session cookie.

// Nothing here authorizes anything (SPEC Section 10); that happens in route handlers and core.

import { NextResponse, type NextRequest } from "next/server";
import { hasSessionCookie, pageNeedsSession } from "./server/session-gate";
import { isSetupComplete, pageNeedsSetup } from "./server/setup-gate";

/**
 * Redirects pages to /setup while no household exists, and /app to /login without a session cookie.
 *
 * @param request - The incoming request.
 * @returns A redirect, or nothing to let the request through.
 */
export async function proxy(request: NextRequest): Promise<NextResponse | undefined> {
  const { pathname } = request.nextUrl;
  if (!pageNeedsSetup(pathname)) return undefined;
  // Only a definite "no household yet" redirects; a database that can't answer lets the request through.
  if ((await isSetupComplete()) === false) {
    return NextResponse.redirect(new URL("/setup", request.url));
  }
  if (pageNeedsSession(pathname) && !hasSessionCookie(request.headers.get("cookie"))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return undefined;
}

export const config = {
  // Pages only; health endpoints and assets are filtered again in pageNeedsSetup, which is the tested rule. The matcher
  // keeps Next.js from running the proxy for the build's static files and the API at all. NOTE: a request the proxy
  // runs for has its body copied for it, only up to 10 MB (Next.js's proxyClientMaxBodySize), and the route then
  // sees the body cut short there; no API route should have to know that (#588 found it with photo uploads).
  matcher: ["/((?!_next/static|_next/image|api/).*)"],
};
