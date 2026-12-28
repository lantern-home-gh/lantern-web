// route.ts: GET /api/v1/me: the signed-in person's account, the household member linked to it and where they are in
// their first run, and the environment this instance runs in.

import {
  ForbiddenError,
  findMemberByUserId,
  getAccountUser,
  getAppEnv,
  getDb,
  onboardingStageOf,
  passwordChangeRequired,
} from "@app/core";
import type { MeResponse } from "@app/shared";
import { defineRoute } from "@/server/route";

// Evaluated on every request, never prerendered at build time.
export const dynamic = "force-dynamic";

/**
 * Answers with the caller's account, member, the environment, whether they must choose a new password first, and their
 * member's first-run stage (null without an active member); 401 without a session, 403 for a display, which has no
 * account.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<MeResponse> => {
    if (principal.kind !== "user") throw new ForbiddenError("Displays don't have an account.");
    const db = getDb();
    const [user, member, passwordChange, onboarding] = await Promise.all([
      getAccountUser(db, principal.userId),
      findMemberByUserId(db, principal.userId),
      passwordChangeRequired(db, principal.userId),
      onboardingStageOf(db, principal.userId),
    ]);
    return {
      user,
      member,
      environment: getAppEnv(),
      passwordChangeRequired: passwordChange,
      onboarding,
    };
  },
});
