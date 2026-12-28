// cors.ts: the CORS headers that let the mobile app call /api/v1 from its own origin, set in next.config.ts.

// The app is Lantern's client bundled into a WebView, served from Capacitor's own origin: `capacitor://localhost` on
// iOS and `https://localhost` on Android (Capacitor's defaults). Those two origins, and no others, may read /api/v1's
// answers. No credentials are allowed (no `Access-Control-Allow-Credentials`), so a cross-origin request never carries
// the browser's session cookie: the app proves itself with its bearer token (app-tokens.ts), which a page at either
// origin would also need. Preflights are answered by Next.js's own OPTIONS for every route handler.

import type { SecurityHeader } from "./security-headers";

/** The origins the mobile app runs at. */
export const APP_ORIGINS = ["capacitor://localhost", "https://localhost"] as const;

/** One of next.config.ts's `headers()` rules: a path, a condition on a request header, and the headers to add. */
export interface HeaderRule {
  readonly source: string;
  readonly has: readonly {
    readonly type: "header";
    readonly key: string;
    readonly value: string;
  }[];
  readonly headers: readonly SecurityHeader[];
}

/**
 * Escapes a string for the regular expression Next.js matches a `has` value with.
 *
 * @param text - The literal text.
 * @returns The pattern that matches only it.
 */
function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/**
 * The rules: for each app origin, a request to /api/v1 from it gets that origin back, never `*`.
 *
 * @returns One rule per origin, for next.config.ts.
 */
export function corsRules(): HeaderRule[] {
  return APP_ORIGINS.map((origin) => ({
    source: "/api/v1/:path*",
    has: [{ type: "header", key: "origin", value: literal(origin) }],
    headers: [
      { key: "Access-Control-Allow-Origin", value: origin },
      { key: "Access-Control-Allow-Methods", value: "GET, POST, PUT, PATCH, DELETE, OPTIONS" },
      {
        key: "Access-Control-Allow-Headers",
        value: "Authorization, Content-Type, Idempotency-Key",
      },
      // A preflight is remembered for ten minutes, so the app doesn't ask before every request.
      { key: "Access-Control-Max-Age", value: "600" },
      // The answer differs by origin, so a cache between must keep them apart.
      { key: "Vary", value: "Origin" },
    ],
  }));
}
