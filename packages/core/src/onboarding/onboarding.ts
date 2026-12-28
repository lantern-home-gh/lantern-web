// onboarding.ts: a member's own first run: the stage they're at, read for GET /me, and set by the welcome, the Getting
// started card, and More's way back to them.

// The stage is one column on `member`, kept per person on the server, so it follows them from browser to phone and one
// person's Skip on a shared laptop hides nothing for the rest of the family (docs/decisions/1317-onboarding.md).

import type { MemberRole, OnboardingStage, OnboardingStageResponse } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** The signed-in member a first run belongs to. */
export interface OwnMember {
  readonly userId: string;
  readonly memberId: string;
  readonly role: MemberRole;
}

/**
 * The member whose own first run a principal is asking about: a signed-in person's, the contributor's included. A
 * display has none, even with a PIN entered: the screen is the household's, and nothing of the first run shows there.
 *
 * @param principal - Who is asking, already allowed to read the household.
 * @returns Their login, member, and role.
 * @throws ForbiddenError for a display or a login without a member.
 */
export function ownMember(principal: Principal): OwnMember {
  if (principal.kind !== "user" || principal.memberId === null || principal.role === null) {
    throw new ForbiddenError("Only a signed-in member has a first run of their own.");
  }
  return { userId: principal.userId, memberId: principal.memberId, role: principal.role };
}

/**
 * The stage of a login's member, for GET /me.
 *
 * A deactivated member's login resolves as a login without a member (`userPrincipal` in auth/session.ts), so it can
 * neither read its steps nor move its stage; it answers null, as one without a member does, so nothing of the first
 * run opens for it.
 *
 * @param db - The database.
 * @param userId - The Better Auth user id.
 * @returns The member's stage, or null for a login without an active member.
 */
export async function onboardingStageOf(db: Db, userId: string): Promise<OnboardingStage | null> {
  const row = await db.member.findUnique({
    where: { userId },
    select: { onboarding: true, active: true },
  });
  return row?.active === true ? row.onboarding : null;
}

/**
 * Moves the signed-in member's own first run to a stage: `checklist` when the welcome closes, `done` on Skip, Hide, or
 * Close, and `welcome` from More. A state, never a toggle, so a retry changes nothing. Every role has one, so it asks
 * for `household.read`, which the contributor has too. Not audited: it's a person's own screen, like their buddy.
 *
 * @param db - The database.
 * @param principal - The signed-in member.
 * @param stage - The stage to be at.
 * @returns The stage now.
 * @throws ForbiddenError for a display or a login without a member; NotFoundError if the member is gone.
 * Side effects: writes `member.onboarding` and publishes a `member` notice, which refreshes /me on the person's other
 * devices, so a card hidden on one closes on the rest.
 */
export async function setOwnOnboarding(
  db: Db,
  principal: Principal,
  stage: OnboardingStage,
): Promise<OnboardingStageResponse> {
  authorize(principal, "household.read");
  const { memberId } = ownMember(principal);
  await db.$transaction(async (tx) => {
    const { count } = await tx.member.updateMany({
      where: { id: memberId },
      data: { onboarding: stage },
    });
    if (count === 0) throw new NotFoundError("That member no longer exists.");
    await publishChange(tx, ["member"], [memberId]);
  });
  return { stage };
}
