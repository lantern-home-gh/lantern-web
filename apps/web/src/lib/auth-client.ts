// auth-client.ts: Better Auth's browser client, for the sign-in form and sign-out. It talks to /api/auth on the page's
// own origin and sends the session cookie; screens read the session through /api/v1/me instead.

import { createAuthClient } from "better-auth/react";

let client: ReturnType<typeof createAuthClient> | undefined;

/**
 * The browser-side auth client, made on first use. Not at import: the mobile app's bundle imports sign-out on every
 * screen, and on iOS its origin is `capacitor://localhost`, which Better Auth refuses as a base URL, so making the
 * client then broke every screen. The app signs in and out through its host and never calls this.
 *
 * @returns The client.
 */
export function authClient(): ReturnType<typeof createAuthClient> {
  client ??= createAuthClient();
  return client;
}
