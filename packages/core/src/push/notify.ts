// notify.ts: telling people something: the browsers of the users named that want this kind of notification, each sent
// its push by the worker's send-push job, so a request never waits on a push service.

import { nowInstant, type PushPrefs, type Temporal } from "@app/shared";
import type { Db } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { KeysUnreadableError, NotFoundError, ValidationFailedError } from "../errors";
import { sendJob } from "../jobs/queue";
import type { Principal } from "../principal";
import { pushKeysState } from "./keys";
import type { PushMessage } from "./send";
import { readPushPrefs, readSubscription } from "./subscriptions";

/** The worker's queue of single pushes. */
export const SEND_PUSH_QUEUE = "send-push";

/** One push the send-push job sends. */
export interface SendPushJob {
  readonly subscriptionId: string;
  readonly message: PushMessage;
}

/** The kinds of notification, each a switch in a browser's prefs. */
export type PushKind = {
  [Key in keyof PushPrefs]: PushPrefs[Key] extends boolean ? Key : never;
}[keyof PushPrefs];

/**
 * A push service's 429 or 5xx is retried a few times, sooner at first: 30 seconds, then doubling up to 10 minutes. A
 * notification late by more than its TTL isn't worth sending, and the push service drops it itself.
 */
const RETRIES = { retryLimit: 5, retryDelay: 30, retryBackoff: true, retryDelayMax: 600 } as const;

/**
 * Queues one push to one browser, with the push services' retry policy.
 *
 * @param subscriptionId - The browser.
 * @param message - What to send.
 * @param send - Queues a job; pg-boss's by default.
 * @returns Resolves once queued.
 * @throws Error when the job queue can't be reached.
 * Side effects: one send-push job.
 */
export async function queuePush(
  subscriptionId: string,
  message: PushMessage,
  send: typeof sendJob = sendJob,
): Promise<void> {
  const job: SendPushJob = { subscriptionId, message };
  await send(SEND_PUSH_QUEUE, job, RETRIES);
}

/**
 * Queues a push to each browser of the users named that has this kind turned on.
 *
 * @param db - The database client.
 * @param userIds - The logins to tell; duplicates and users with no browsers are fine.
 * @param kind - The switch a browser must have on.
 * @param message - The message for one browser, from its prefs (its `showDetails` decides what the words may name).
 * @param send - Queues a job; pg-boss's by default.
 * @returns How many pushes were queued.
 * @throws Error when the job queue can't be reached.
 * Side effects: one send-push job per browser.
 */
export async function notifyUsers(
  db: Db,
  userIds: readonly string[],
  kind: PushKind,
  message: (prefs: PushPrefs) => PushMessage,
  send: typeof sendJob = sendJob,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const rows = await db.pushSubscription.findMany({
    // A subscription made with a replaced key pair gets nothing (#1942).
    where: { userId: { in: [...new Set(userIds)] }, keyReplacedAt: null },
    select: { id: true, prefs: true },
  });
  let queued = 0;
  for (const row of rows) {
    const prefs = readPushPrefs(row.prefs);
    if (!prefs[kind]) continue;
    const job: SendPushJob = { subscriptionId: row.id, message: message(prefs) };
    await send(SEND_PUSH_QUEUE, job, RETRIES);
    queued += 1;
  }
  return queued;
}

/** Test notifications per person: a few tries while setting a device up, and no more. */
export const testPushLimiter = new AttemptLimiter(5, 600);

/** What a test send needs from outside, for tests. */
export interface TestPushOptions {
  readonly send?: typeof sendJob;
  readonly limiter?: AttemptLimiter;
  readonly now?: Temporal.Instant;
}

/**
 * Queues a test notification to this browser, whatever kinds it has on: the way to check a device works, as the
 * manual check on Android and iOS does (#725).
 *
 * @param db - The database client.
 * @param principal - The signed-in member whose browser it is.
 * @param endpoint - The browser's endpoint.
 * @param message - The notification, worded by the caller.
 * @param options - For tests: the queue, the limiter, and the time.
 * @throws ForbiddenError for a display, a contributor, or a login without a member.
 * @throws NotFoundError when the endpoint isn't saved for them, or was made with a key pair since replaced.
 * @throws KeysUnreadableError while the household's pair can't be read under this APP_SECRET_KEY.
 * @throws ValidationFailedError `rate_limited` past five in ten minutes.
 * Side effects: one send-push job.
 */
export async function sendTestPush(
  db: Db,
  principal: Principal,
  endpoint: string,
  message: PushMessage,
  options: TestPushOptions = {},
): Promise<void> {
  await readSubscription(db, principal, endpoint);
  // A test that can't be signed, or goes to a subscription made with a replaced key pair, would say Sent for nothing,
  // and a member checking might turn notifications off and lose the device (#1947). Checked before the limit, so a
  // refusal doesn't use up a try.
  if ((await pushKeysState(db)) === "unreadable") throw new KeysUnreadableError("push");
  const marked = await db.pushSubscription.findUniqueOrThrow({
    where: { endpoint },
    select: { keyReplacedAt: true },
  });
  if (marked.keyReplacedAt !== null) {
    throw new NotFoundError("This browser's notifications need saving again. Open the page again.");
  }
  const limiter = options.limiter ?? testPushLimiter;
  if (principal.kind !== "user" || !limiter.allow(principal.userId, options.now ?? nowInstant())) {
    throw new ValidationFailedError(
      "Too many test notifications; try again in a few minutes.",
      "rate_limited",
    );
  }
  const row = await db.pushSubscription.findUniqueOrThrow({
    where: { endpoint },
    select: { id: true },
  });
  const job: SendPushJob = { subscriptionId: row.id, message };
  await (options.send ?? sendJob)(SEND_PUSH_QUEUE, job, RETRIES);
}
