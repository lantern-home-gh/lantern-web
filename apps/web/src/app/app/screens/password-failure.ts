// password-failure.ts: which words More → Password shows for a refused change.

import type { Plan } from "@app/shared";

/** What the server can refuse, in words; anything else is a plain failure. */
const KNOWN_FAILURES = ["wrong_password", "common_password", "rate_limited"] as const;

/** A key under `app.password.failures` in en.json. */
export type PasswordFailureKey = (typeof KNOWN_FAILURES)[number] | "rate_limited_hosted" | "failed";

/**
 * The words for a refusal. Too many tries waits 10 seconds on a self-hosted install and 15 minutes on a hosted plan
 * (`PASSWORD_TRIES` in @app/core, #2007), so it's worded by the plan, read as self-hosted while it isn't known.
 *
 * @param code - The problem's code, if the server answered with one.
 * @param plan - The household's plan, if it has loaded.
 * @returns The key of the words to show.
 */
export function failureKey(code: string | undefined, plan: Plan | undefined): PasswordFailureKey {
  const known = KNOWN_FAILURES.find((candidate) => candidate === code);
  if (known === "rate_limited" && plan !== undefined && plan !== "self") {
    return "rate_limited_hosted";
  }
  return known ?? "failed";
}
