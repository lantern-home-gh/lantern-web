// onboarding.ts: a member's first run on the wire: where they are in it (the welcome, the Getting started card, or
// done), and the first steps the card lists for their role, each with whether the household has done it yet.

// The steps are worked out on the server from the household's data (firstSteps in @app/core), so nothing is marked by
// hand and a step done on another device, or by someone else, ticks too (docs/decisions/1317-onboarding.md).

import * as z from "zod";

/**
 * A member's first run, in order: the welcome still to come, the Getting started card on Home, or done (skipped,
 * hidden, or finished). Bringing it back from More sets `welcome` again.
 */
export const ONBOARDING_STAGES = ["welcome", "checklist", "done"] as const;

export const onboardingStageSchema = z.enum(ONBOARDING_STAGES);

/** Body of PUT /me/onboarding: the stage to be at. A state, never a toggle, so sending it twice changes nothing. */
export const onboardingUpdateSchema = z.object({ stage: onboardingStageSchema });

/** Response of PUT /me/onboarding: the stage now. */
export const onboardingStageResponseSchema = z.object({ stage: onboardingStageSchema });

/**
 * Every first step the server can answer, across the roles; `firstSteps` in @app/core orders each role's own. A later
 * module adds its step here, as a module adds its card to DASHBOARD_CARDS.
 */
export const FIRST_STEP_IDS = [
  "event",
  "calendars",
  "family",
  "chore",
  "display",
  "phone",
  "password",
  "feed",
  "buddy",
  "chore-done",
  "goal",
] as const;

/**
 * Response of GET /me/onboarding: the caller's role's first steps in order, each done or not. An id is any string on
 * the wire, not one of {@link FIRST_STEP_IDS}, so a step a newer server adds can't break an older app's parse: the
 * client shows only the ids it knows.
 */
export const onboardingStepsSchema = z.object({
  steps: z.array(z.object({ id: z.string(), done: z.boolean() })),
});

export type OnboardingStage = z.infer<typeof onboardingStageSchema>;
export type OnboardingUpdate = z.infer<typeof onboardingUpdateSchema>;
export type OnboardingStageResponse = z.infer<typeof onboardingStageResponseSchema>;
export type FirstStepId = (typeof FIRST_STEP_IDS)[number];
export type OnboardingSteps = z.infer<typeof onboardingStepsSchema>;
