// key-health.ts: whether the push and link key pairs read under this APP_SECRET_KEY, and the admin's reset of the ones
// that don't, which is the only way either is replaced (#1942).

// After a restore under another key, nothing replaces the pairs by itself: the admin first gets the chance to put the
// old key back, which brings notifications and links back as they were. Only when they can't does the reset make new
// pairs, and then each person turns notifications on again and each linked household is linked again.

import type { KeyHealth } from "@app/shared";
import type { Db } from "../db";
import { linkKeyState, replaceUnreadableLinkKey, type LinkKeyDeps } from "../links/keys";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { pushKeysState, replaceUnreadablePushKeys, type PushKeyDeps } from "../push/keys";

/** The secret both pairs are sealed under; the environment's by default. */
export type KeyHealthDeps = PushKeyDeps & LinkKeyDeps;

/**
 * Whether each pair reads.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param deps - The secret.
 * @returns Each pair's state.
 * @throws ForbiddenError for anyone but an admin; Error when `APP_SECRET_KEY` isn't set or a stored value is
 *   malformed.
 */
export async function getKeyHealth(
  db: Db,
  principal: Principal,
  deps: KeyHealthDeps = {},
): Promise<KeyHealth> {
  authorize(principal, "settings.manage");
  return { push: await pushKeysState(db, deps), links: await linkKeyState(db, deps) };
}

/**
 * Replaces each pair that doesn't read with a new one; a pair that reads is left alone, so a reset repeated, or made
 * after the old key was put back, changes nothing.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param deps - The secret.
 * @returns Each pair's state afterwards.
 * @throws ForbiddenError for anyone but an admin; Error as {@link getKeyHealth}.
 * Side effects: as `replaceUnreadablePushKeys` (every subscription marked, its prefs kept) and `replaceUnreadableLinkKey` (every link
 *   marked to be linked again, `link` notices), each audited with the admin.
 */
export async function resetUnreadableKeys(
  db: Db,
  principal: Principal,
  deps: KeyHealthDeps = {},
): Promise<KeyHealth> {
  authorize(principal, "settings.manage");
  await replaceUnreadablePushKeys(db, principal, deps);
  await replaceUnreadableLinkKey(db, principal, deps);
  return getKeyHealth(db, principal, deps);
}
