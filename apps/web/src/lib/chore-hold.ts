// chore-hold.ts: whether holding a chore's check asks who did it or whether it was skipped, as holding a to-do's asks.

import type { MemberRole } from "@app/shared";
import type { Surface } from "./navigation";

/**
 * Whether a chore's check holds to choose (#789, #2033): any chore not yet done, in the app, for an adult or admin.
 * The hold offers who did it (anyone's chore: the members on screen; a member's: that member) and Skipped, which only
 * an adult or admin may say. A child's hold is a tap, since they may credit only themselves and skip nothing; a display
 * asks who for anyone's chore on a tap already, and skipping there would need an adult's PIN.
 *
 * @param options - The card and who is looking.
 * @param options.surface - The app or a display.
 * @param options.role - In the app, the signed-in member's role.
 * @param options.open - Whether the chore isn't done or skipped yet.
 * @returns Whether a hold chooses.
 */
export function choresHold({
  surface,
  role,
  open,
}: {
  readonly surface: Surface;
  readonly role?: MemberRole | null;
  readonly open: boolean;
}): boolean {
  return surface === "app" && (role === "admin" || role === "adult") && open;
}
