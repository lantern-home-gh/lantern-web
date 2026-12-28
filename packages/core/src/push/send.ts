// send.ts: sending one push to one browser: the payload encrypted for it, the request signed, and the push service's
// answer acted on.

// The endpoint is an address the browser chose, so the request goes through the guarded fetch like any other such
// address (SPEC Section 10): a subscription pointing into the server's own network is refused, never sent.

import { pushSubscriptionKeysSchema, type PushPayload } from "@app/shared";
import type { Db } from "../db";
import { BlockedAddressError, allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { encryptPayload } from "./encrypt";
import { KeysUnreadableError } from "../errors";
import { pushKeyPair, type PushKeyDeps } from "./keys";
import type { VapidKeys } from "./vapid";
import { vapidAuthorization } from "./vapid";

/** How long a push service gets to answer. */
const TIMEOUT_MS = 10_000;

/** What to send, and how the push service should treat it (RFC 8030 Section 5). */
export interface PushMessage {
  readonly payload: PushPayload;
  /** How long the push service holds it for a device that's offline, in seconds; a reminder's is short. */
  readonly ttlSeconds: number;
  /** A device saving its battery may hold back `low` and `very-low`; a reminder at its time is `high`. */
  readonly urgency: "very-low" | "low" | "normal" | "high";
}

/**
 * What came of a send:
 * - `sent`: the push service took it;
 * - `gone`: the subscription has ended (404 or 410, or it was removed meanwhile), and its row is removed;
 * - `refused`: the push service refused it in a way a retry won't change (400, 401, 403, 413, a redirect), or the
 *   address is in a private network;
 * - `held`: the household's key pair can't be read under this APP_SECRET_KEY, so nothing was signed or sent, and the
 *   subscription stays (#1942).
 */
export type PushOutcome = "sent" | "gone" | "refused" | "held";

/** A push service that couldn't take a push just now (429, a 5xx, or no answer): pg-boss retries the job. */
export class PushRetryError extends Error {}

/** What sending needs from outside, so tests can point it at a local push server. */
export interface SendPushDeps extends PushKeyDeps {
  /** The fetch to send with; the guarded fetch by default. */
  readonly fetch?: typeof fetch;
  /** The contact the push service can reach the household at (VAPID's `sub`); `APP_BASE_URL` by default. */
  readonly subject?: string;
}

/**
 * Sends one push to one subscription.
 *
 * @param db - The database client.
 * @param subscriptionId - The `push_subscription` row.
 * @param message - The payload, its TTL, and its urgency.
 * @param deps - The fetch, the contact, and the secret the key pair is kept with.
 * @returns What came of it.
 * @throws PushRetryError for a 429, a 5xx, or a request that failed or timed out, so the job is tried again.
 * Network calls: one POST to the subscription's push service. Side effects: removes the subscription when the push
 *   service says it has ended, or when its stored keys can't be read. Nothing is sent, and `held` answered, while the
 *   household's pair can't be read under this APP_SECRET_KEY.
 */
export async function sendPush(
  db: Db,
  subscriptionId: string,
  message: PushMessage,
  deps: SendPushDeps = {},
): Promise<PushOutcome> {
  const row = await db.pushSubscription.findUnique({
    where: { id: subscriptionId },
    select: { endpoint: true, keys: true, keyReplacedAt: true },
  });
  // Made with a key pair since replaced, it can't be pushed to; its row waits for the browser to take its prefs.
  if (row?.keyReplacedAt !== null) return "gone";
  const keys = pushSubscriptionKeysSchema.safeParse(row.keys);
  if (!keys.success) {
    await db.pushSubscription.deleteMany({ where: { id: subscriptionId } });
    return "gone";
  }
  let pair: VapidKeys;
  try {
    pair = await pushKeyPair(db, deps);
  } catch (error) {
    // A pair this APP_SECRET_KEY can't read signs nothing, and isn't replaced here: an admin puts the old key back or
    // resets it (#1942). The subscription stays for either.
    if (error instanceof KeysUnreadableError) return "held";
    throw error;
  }
  const body = await encryptPayload(
    keys.data,
    new TextEncoder().encode(JSON.stringify(message.payload)),
  );
  const send = deps.fetch ?? createGuardedFetch({ allowHosts: allowedPrivateHosts() });
  let response: Response;
  try {
    response = await send(row.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(
          row.endpoint,
          pair,
          deps.subject ?? process.env.APP_BASE_URL ?? "",
        ),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(message.ttlSeconds),
        Urgency: message.urgency,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof BlockedAddressError) return "refused";
    throw new PushRetryError("The push service didn't answer.", { cause: error });
  }
  // Nothing in the answer is needed; drain it so the connection closes.
  await response.body?.cancel();
  if (response.status >= 200 && response.status < 300) return "sent";
  if (response.status === 404 || response.status === 410) {
    await db.pushSubscription.deleteMany({ where: { id: subscriptionId } });
    return "gone";
  }
  if (response.status === 429 || response.status >= 500) {
    throw new PushRetryError(`The push service answered ${String(response.status)}.`);
  }
  return "refused";
}
