// principal.ts: who is making a request. The route wrapper resolves one per request and every permission check
// starts from it (SPEC Section 7, permissions.ts).

import type { DisplayPermissions, MemberRole } from "@app/shared";

/**
 * The caller of a request. Resolved once, with everything a permission check needs, so `can` never touches the
 * database.
 *
 * - `anonymous`: no session and no device credential.
 * - `user`: a person signed in with Better Auth; `memberId` and `role` are their active household member, or both
 *   `null` for a login without one (not linked yet, or deactivated).
 * - `device`: a paired display, with the toggles for what it may do without a PIN.
 * - `device-elevated`: a paired display after a member entered their PIN, acting as that member until it expires.
 */
export type Principal =
  | { readonly kind: "anonymous" }
  | {
      readonly kind: "user";
      readonly userId: string;
      readonly memberId: string | null;
      readonly role: MemberRole | null;
    }
  | {
      readonly kind: "device";
      readonly deviceId: string;
      readonly permissions: DisplayPermissions;
      /** Beyond the plan's displays (HOST-1): every check refuses it with `not_in_plan`. */
      readonly overPlan?: true;
    }
  | {
      readonly kind: "device-elevated";
      readonly deviceId: string;
      readonly memberId: string;
      readonly role: MemberRole;
      readonly overPlan?: true;
    };

/** The principal of a request with no credentials. */
export const ANONYMOUS: Principal = { kind: "anonymous" };

/**
 * Names a principal for logs and audit rows, never for display.
 *
 * @param principal - Any principal.
 * @returns `anonymous`, `user:<id>`, or `device:<id>`.
 */
export function describePrincipal(principal: Principal): string {
  switch (principal.kind) {
    case "anonymous":
      return "anonymous";
    case "user":
      return `user:${principal.userId}`;
    case "device":
    case "device-elevated":
      return `device:${principal.deviceId}`;
  }
}

/**
 * The member a principal acts as, for "added by" and "recorded by" columns.
 *
 * @param principal - Any principal.
 * @returns Their member id; null for a display without a PIN, a login without a member, or no one.
 */
export function actingMemberId(principal: Principal): string | null {
  return principal.kind === "user" || principal.kind === "device-elevated"
    ? principal.memberId
    : null;
}
