// key-health.ts: whether the push and link key pairs read under the server's APP_SECRET_KEY, for the admin's notice
// and reset (GET /api/v1/settings/keys, POST /api/v1/settings/keys/reset).

import * as z from "zod";

/** A pair's state: it reads, it was sealed under another key (a restore), or there's none yet. */
export const KEY_STATES = ["ok", "unreadable", "none"] as const;

/** Response of GET /settings/keys and POST /settings/keys/reset. */
export const keyHealthSchema = z.object({
  push: z.enum(KEY_STATES),
  links: z.enum(KEY_STATES),
});

export type KeyHealth = z.infer<typeof keyHealthSchema>;

/**
 * Whether either pair waits for an admin: putting the old APP_SECRET_KEY back, or resetting it.
 *
 * @param health - The pairs' states.
 * @returns True when one can't be read.
 */
export function keysNeedAttention(health: KeyHealth): boolean {
  return health.push === "unreadable" || health.links === "unreadable";
}
