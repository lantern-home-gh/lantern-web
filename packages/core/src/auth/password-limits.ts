// password-limits.ts: how often a password may be tried where Lantern checks it outside Better Auth, as the phone
// app's sign-in and a password change do, by the kind of install.

// A self-hosted install allows what Better Auth's own sign-in does, 3 tries in 10 seconds, so a wrong password never
// means waiting minutes, and nobody can keep a parent out for long by guessing wrong on purpose. A hosted plan keeps
// five in 15 minutes: every hosted household is on the open internet at an address that's easy to guess
// (docs/decisions/2007-self-hosted-retries.md).

import type { Plan } from "@app/shared";
import { AttemptLimiter } from "../devices/elevation";
import { getPlan } from "../plan";

/** Tries allowed in a window: Better Auth's sign-in rule on a self-hosted install, and five in 15 minutes hosted. */
export const PASSWORD_TRIES = {
  self: { attempts: 3, windowSeconds: 10 },
  hosted: { attempts: 5, windowSeconds: 15 * 60 },
} as const;

/** The limiter for a plan; {@link passwordLimiters} makes one. */
export type PasswordLimiters = (plan?: Plan) => AttemptLimiter;

/**
 * Makes one place's limiters, one per kind of install. The plan comes from the environment, so a process only ever
 * uses one of them; both exist so tests can set `APP_PLAN` either way.
 *
 * @returns The chooser: the self-hosted limiter for `self`, the hosted one for `free` and `full`. Its plan defaults to
 *   {@link getPlan}'s, read on each call.
 */
export function passwordLimiters(): PasswordLimiters {
  const self = new AttemptLimiter(PASSWORD_TRIES.self.attempts, PASSWORD_TRIES.self.windowSeconds);
  const hosted = new AttemptLimiter(
    PASSWORD_TRIES.hosted.attempts,
    PASSWORD_TRIES.hosted.windowSeconds,
  );
  return (plan = getPlan()) => (plan === "self" ? self : hosted);
}
