// route.ts: GET and PUT /api/v1/me/onboarding: the signed-in member's first steps, and the stage of their first run.

import { firstSteps, getDb, setOwnOnboarding } from "@app/core";
import {
  onboardingUpdateSchema,
  type OnboardingStageResponse,
  type OnboardingSteps,
  type OnboardingUpdate,
} from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The signed-in member's first steps for Getting started, each done or not, worked out from the household's data.
 * 401 without credentials, 403 for a display or a login without a member. Reads only.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<OnboardingSteps> => firstSteps(getDb(), principal),
});

/**
 * Moves the signed-in member's first run to the stage sent, and answers with it. 401 without credentials, 403 for a
 * display or a login without a member, 400 for a stage that isn't one. Side effects: as setOwnOnboarding.
 */
export const PUT = defineRoute<OnboardingUpdate>({
  method: "PUT",
  auth: "required",
  body: onboardingUpdateSchema,
  handler: ({ principal, body }): Promise<OnboardingStageResponse> =>
    setOwnOnboarding(getDb(), principal, body.stage),
});
