// test-support.ts: the devices route tests resolve principals the way the app does for displays: a test header
// stands in for a session (as in the members tests), and otherwise the real device cookie resolver runs.

import { ANONYMOUS, principalFromDevice, type Principal } from "@app/core";
import { PRINCIPAL_HEADER } from "../members/test-support";

export { PRINCIPAL_HEADER, call, seedHousehold, type Seed } from "../members/test-support";

/**
 * The header principal when present; otherwise the device cookie; otherwise anonymous.
 *
 * @param request - The request.
 * @returns The principal.
 */
export async function resolvePrincipal(request: Request): Promise<Principal> {
  const header = request.headers.get(PRINCIPAL_HEADER);
  if (header !== null) return JSON.parse(header) as Principal;
  return (await principalFromDevice(request.headers)) ?? ANONYMOUS;
}
