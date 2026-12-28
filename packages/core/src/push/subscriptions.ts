// subscriptions.ts: browsers' push subscriptions, saved, read back, and removed by the signed-in user they belong to,
// with the kinds of notification each wants.

import {
  DEFAULT_PUSH_PREFS,
  pushPrefsSchema,
  type PushPrefs,
  type PushSubscription,
  type PushSubscriptionBody,
} from "@app/shared";
import type { Db, Tx } from "../db";
import { ForbiddenError, NotFoundError, ValidationFailedError } from "../errors";
import type { Principal } from "../principal";
import { fromBase64Url } from "./encrypt";
import { pushPublicKey, type PushKeyDeps } from "./keys";

/**
 * The user whose subscriptions a principal manages. Notifications go to people, so a display has none, and neither
 * does a contributor, whose app is Photos alone (APP-5).
 *
 * @param principal - Who is asking.
 * @returns Their login's id.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 */
function subscriberOf(principal: Principal): string {
  if (
    principal.kind !== "user" ||
    principal.memberId === null ||
    principal.role === null ||
    principal.role === "contributor"
  ) {
    throw new ForbiddenError("Notifications are for a member's own devices, signed in.");
  }
  return principal.userId;
}

/**
 * Reads stored prefs, giving every kind the stored blob lacks its default, and every kind back to off if the blob
 * can't be read.
 *
 * @param stored - The `prefs` column.
 * @returns The prefs.
 */
export function readPushPrefs(stored: unknown): PushPrefs {
  const parsed = pushPrefsSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_PUSH_PREFS;
}

/**
 * The household's public key, for a browser to subscribe with.
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param deps - The secret, in case the pair is made here.
 * @returns The key, uncompressed and base64url.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 * Side effects: makes the key pair, the first time (`ensurePushKeys`).
 */
export async function subscriptionKey(
  db: Db,
  principal: Principal,
  deps: PushKeyDeps = {},
): Promise<string> {
  subscriberOf(principal);
  return pushPublicKey(db, deps);
}

/**
 * Saves this browser's subscription for the signed-in user. A browser has one subscription per origin, so one saved
 * by someone else, who signed in here before, becomes this user's, with every kind off again unless the body says.
 * Its own user saving it again keeps their prefs unless the body gives new ones, and so does a new subscription naming
 * the one it `replaces`, made with a key pair since replaced, which then goes (#1942).
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param body - The endpoint and keys from `PushSubscription.toJSON()`, and the prefs.
 * @returns The subscription, as its browser reads it.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 * @throws ValidationFailedError `invalid_push_keys` for a `p256dh` that isn't an uncompressed point.
 * Side effects: writes the `push_subscription` row, and deletes the one it replaces.
 */
export async function saveSubscription(
  db: Db,
  principal: Principal,
  body: PushSubscriptionBody,
): Promise<PushSubscription> {
  const userId = subscriberOf(principal);
  if (fromBase64Url(body.keys.p256dh)[0] !== 0x04) {
    throw new ValidationFailedError(
      "The p256dh key isn't an uncompressed P-256 point.",
      "invalid_push_keys",
    );
  }
  const existing = await db.pushSubscription.findUnique({
    where: { endpoint: body.endpoint },
    select: { userId: true, prefs: true },
  });
  // The subscription this browser made with a replaced key pair, when it's this person's: its prefs come across (#1942).
  const replaced =
    body.replaces === undefined || body.replaces === body.endpoint
      ? null
      : await db.pushSubscription.findFirst({
          // Any of this person's rows, marked or not: a tab left open across the reset may have cleared the mark with a
          // plain save, and its choices should still come across (#1950). Only the browser that replaced it names it.
          where: { endpoint: body.replaces, userId },
          select: { id: true, prefs: true },
        });
  const kept = existing?.userId === userId ? existing.prefs : replaced?.prefs;
  const prefs = body.prefs ?? (kept === undefined ? DEFAULT_PUSH_PREFS : readPushPrefs(kept));
  const keys = { p256dh: body.keys.p256dh, auth: body.keys.auth };
  // An upsert on the one unique column runs as INSERT … ON CONFLICT, so two saves from one browser at once (a
  // retry overtaking its first try) leave one row rather than failing. Saving clears a replaced key's mark: the
  // browser has just given its subscription for the current pair.
  const row = await db.$transaction(async (tx) => {
    const saved = await tx.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: { userId, endpoint: body.endpoint, keys, prefs },
      update: { userId, keys, prefs, keyReplacedAt: null },
      select: { endpoint: true, prefs: true },
    });
    if (replaced !== null) await tx.pushSubscription.deleteMany({ where: { id: replaced.id } });
    return saved;
  });
  return { endpoint: row.endpoint, prefs: readPushPrefs(row.prefs) };
}

/**
 * This browser's subscription, for its page of switches.
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param endpoint - The browser's endpoint.
 * @returns The subscription.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 * @throws NotFoundError when the endpoint isn't saved, or is saved for someone else.
 */
export async function readSubscription(
  db: Db,
  principal: Principal,
  endpoint: string,
): Promise<PushSubscription> {
  const userId = subscriberOf(principal);
  const row = await db.pushSubscription.findUnique({
    where: { endpoint },
    select: { userId: true, prefs: true },
  });
  if (row?.userId !== userId) throw new NotFoundError("This browser has no notifications here.");
  return { endpoint, prefs: readPushPrefs(row.prefs) };
}

/**
 * Removes this browser's subscription: notifications turned off here, or signing out. Repeating it, or removing one
 * that isn't the user's, changes nothing.
 *
 * @param db - The database client.
 * @param principal - The signed-in member.
 * @param endpoint - The browser's endpoint.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 * Side effects: deletes the `push_subscription` row, if it's theirs.
 */
export async function removeSubscription(
  db: Db,
  principal: Principal,
  endpoint: string,
): Promise<void> {
  const userId = subscriberOf(principal);
  await db.pushSubscription.deleteMany({ where: { endpoint, userId } });
}

/**
 * Drops a login's browsers from push, for a password change or reset. Reminders go to every subscription whose prefs
 * want them, whether or not its browser is still signed in, so a lost phone kept getting the family's events and
 * chores after the change meant to cut it off (#1352).
 *
 * @param tx - The change's transaction.
 * @param userId - The login.
 * @param keepEndpoint - The browser that made the change, which keeps its own, as it keeps its session.
 *
 * Side effects: deletes `push_subscription` rows.
 */
export async function dropPushSubscriptions(
  tx: Tx,
  userId: string,
  keepEndpoint?: string,
): Promise<void> {
  await tx.pushSubscription.deleteMany({
    where: { userId, ...(keepEndpoint === undefined ? {} : { endpoint: { not: keepEndpoint } }) },
  });
}
