// me.ts: GET /api/v1/me, who is signed in: the account, and the household member it is linked to.

import * as z from "zod";
import { memberSchema } from "./members";
import { onboardingStageSchema } from "./onboarding";

/** The signed-in person's account. */
export const accountUserSchema = z.object({
  id: z.string(),
  email: z.email(),
  name: z.string(),
});

/** Where this instance runs (OPS-6); outside `prod` the app shows a banner and offers reset to demo. */
export const appEnvironmentSchema = z.enum(["prod", "dev", "local"]);

/**
 * Response of GET /me. `member` is `null` for a login no member is linked to. A login still on a password the CLI
 * generated gets its member and stage too, with `passwordChangeRequired`, though no route but this and
 * `PUT /me/password` answers it until it chooses its own.
 */
export const meResponseSchema = z.object({
  user: accountUserSchema,
  member: memberSchema.nullable(),
  environment: appEnvironmentSchema,
  /**
   * The login signed in with a password the operator's CLI generated, and must choose its own before anything else
   * works (ASVS 6.4.1). False when left out, as a cache from before it was added has it.
   */
  passwordChangeRequired: z.boolean().default(false),
  /**
   * The member's first run (SET-6, SET-7): `welcome`, `checklist`, or `done`. Null for a login without an active
   * member (a deactivated one's login has none to move), and when left out, as a server from before it was added does,
   * so nothing of it opens by itself there.
   */
  onboarding: onboardingStageSchema.nullable().default(null),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;
