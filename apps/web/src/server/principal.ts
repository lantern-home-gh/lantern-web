// principal.ts: turns a request's credentials into a Principal. Each kind of credential has a resolver; the first
// one that recognizes the request wins, and a request none recognizes is anonymous.

import {
  ANONYMOUS,
  principalFromAppToken,
  principalFromDevice,
  principalFromSession,
  type Principal,
} from "@app/core";

/**
 * Recognizes one kind of credential. Returns `null` when the request doesn't carry it, so the next resolver gets a
 * turn. May throw a domain error for a credential that is present but invalid.
 */
export type PrincipalResolver = (request: Request) => Promise<Principal | null>;

/**
 * A person signed in with Better Auth: the session cookie names them.
 *
 * @param request - The incoming request.
 * @returns Their `user` principal, or `null` without a valid session.
 */
export const sessionResolver: PrincipalResolver = (request) =>
  principalFromSession(request.headers);

/**
 * A paired display: the device cookie names it (DSP-1).
 *
 * @param request - The incoming request.
 * @returns Its `device` principal, or `null` without a valid, unrevoked credential.
 */
export const deviceResolver: PrincipalResolver = (request) => principalFromDevice(request.headers);

/**
 * The mobile app: its `Authorization: Bearer` token names a login (APP-6).
 *
 * @param request - The incoming request.
 * @returns The login's `user` principal, or `null` without a valid, unrevoked app token.
 */
export const appTokenResolver: PrincipalResolver = (request) =>
  principalFromAppToken(request.headers);

/**
 * The resolvers in the order they're tried: a session wins over a device cookie, so an admin signing in on a
 * display acts as themselves, and an app token, which only the app sends, comes last. A static list, not a registry filled at run time, so bundling can't split it
 * between the server's chunks.
 */
export const principalResolvers: readonly PrincipalResolver[] = [
  sessionResolver,
  deviceResolver,
  appTokenResolver,
];

/**
 * Resolves the request's principal.
 *
 * @param request - The incoming request.
 * @param resolvers - The resolvers to try; the default is {@link principalResolvers}. Tests pass their own.
 * @returns The first principal a resolver recognizes, or {@link ANONYMOUS}.
 * @throws Whatever a resolver throws for an invalid credential.
 */
export async function resolvePrincipal(
  request: Request,
  resolvers: readonly PrincipalResolver[] = principalResolvers,
): Promise<Principal> {
  for (const resolve of resolvers) {
    const principal = await resolve(request);
    if (principal !== null) return principal;
  }
  return ANONYMOUS;
}
