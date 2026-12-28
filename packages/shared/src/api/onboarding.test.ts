// onboarding.test.ts: the first run on the wire: a /me without a stage reads as none, a step an older app doesn't know
// still parses, and a stage that isn't one is refused.

import { describe, expect, it } from "vitest";
import { meResponseSchema } from "./me";
import { onboardingStepsSchema, onboardingUpdateSchema } from "./onboarding";

const ME = {
  user: { id: "user-jo", email: "jo@example.com", name: "Jo" },
  member: null,
  environment: "prod",
  passwordChangeRequired: false,
};

describe("the first run on the wire", () => {
  // An older server sends no stage; reading it as none keeps the welcome from opening against it.
  it("SET-6: reads a /me without a stage as null, and keeps one that has one", () => {
    expect(meResponseSchema.parse(ME).onboarding).toBeNull();
    expect(meResponseSchema.parse({ ...ME, onboarding: "checklist" }).onboarding).toBe("checklist");
  });

  // A newer server's step must not break an older phone app's parse; the app shows only the ids it knows.
  it("SET-7: parses a step id this build doesn't know", () => {
    const steps = { steps: [{ id: "budget", done: false }] };
    expect(onboardingStepsSchema.parse(steps)).toEqual(steps);
  });

  it("SET-6: takes only the three stages", () => {
    expect(onboardingUpdateSchema.safeParse({ stage: "done" }).success).toBe(true);
    expect(onboardingUpdateSchema.safeParse({ stage: "later" }).success).toBe(false);
    expect(onboardingUpdateSchema.safeParse({}).success).toBe(false);
  });
});
