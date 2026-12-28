// push.ts: notifications on this device, from the browser's side: whether it can have them, turning them on (asking
// the browser, subscribing, and saving the subscription), turning them off, and a test.

// Turning on must start from a press: browsers, Safari on iOS above all, ask for permission only during one
// (docs/integrations/web-push.md).

import {
  ApiError,
  apiFetch,
  pushKeySchema,
  pushSubscriptionSchema,
  type PushPrefs,
  type PushSubscriptionBody,
} from "@app/shared";
import * as z from "zod";

/**
 * Where this device stands:
 * - `unsupported`: the browser can't show web notifications;
 * - `home-screen`: Safari on an iPhone or iPad, outside the Home Screen, where web push isn't offered;
 * - `no-worker`: no service worker, as in a development build;
 * - `blocked`: the person, or the browser, said no to Lantern's notifications;
 * - `off` and `on`: whether this browser is subscribed.
 */
export type PushDeviceState =
  "unsupported" | "home-screen" | "no-worker" | "blocked" | "off" | "on";

/** What the state comes from, so it can be worked out in a test. */
export interface PushEnvironment {
  /** `PushManager` and `Notification` exist. */
  readonly pushApi: boolean;
  /** `navigator.standalone`, which only Safari on iOS and iPadOS has: false in a tab, true from the Home Screen. */
  readonly standalone: boolean | undefined;
  /** Lantern's service worker is registered. */
  readonly worker: boolean;
  readonly permission: NotificationPermission | undefined;
  /** The browser has a push subscription for Lantern. */
  readonly subscribed: boolean;
}

/**
 * Where a device stands, from what its browser offers.
 *
 * @param env - What the browser has.
 * @returns The state.
 */
export function pushStateOf(env: PushEnvironment): PushDeviceState {
  if (!env.pushApi) return env.standalone === false ? "home-screen" : "unsupported";
  if (!env.worker) return "no-worker";
  if (env.permission === "denied") return "blocked";
  return env.subscribed && env.permission === "granted" ? "on" : "off";
}

/**
 * Lantern's service worker registration, if it has one.
 *
 * @returns It, or undefined.
 */
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration("/");
}

/**
 * This browser's push subscription's address, which a password change keeps while the person's other browsers lose
 * theirs.
 *
 * @returns The endpoint, or undefined without a subscription (or where the browser won't say).
 */
export async function currentPushEndpoint(): Promise<string | undefined> {
  try {
    return (await (await registration())?.pushManager.getSubscription())?.endpoint;
  } catch {
    return undefined;
  }
}

/**
 * This device's state, read from the browser.
 *
 * @returns The state.
 */
export async function readPushState(): Promise<PushDeviceState> {
  const pushApi = "PushManager" in window && "Notification" in window;
  const worker = pushApi ? await registration() : undefined;
  const subscription = await worker?.pushManager.getSubscription();
  return pushStateOf({
    pushApi,
    standalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    worker: worker !== undefined,
    permission: pushApi ? Notification.permission : undefined,
    subscribed: subscription !== null && subscription !== undefined,
  });
}

/**
 * A subscription as the server takes it.
 *
 * @param subscription - The browser's.
 * @returns Its endpoint and keys.
 * @throws Error for a subscription without keys, which no browser that encrypts pushes makes.
 */
function bodyOf(subscription: PushSubscription): PushSubscriptionBody {
  const { endpoint, keys } = subscription.toJSON();
  if (endpoint === undefined || keys?.p256dh === undefined || keys.auth === undefined) {
    throw new Error("The browser's subscription has no keys.");
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/**
 * The household's public key as bytes, as `PushManager.subscribe` takes it.
 *
 * @param publicKey - Base64url, as GET /api/v1/push/key answers.
 * @returns Its 65 bytes.
 */
function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const binary = atob(publicKey.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** This browser has no subscription to act on, though the page thought it had (#1950). */
export class NotSubscribedError extends Error {
  /** Makes the error. */
  constructor() {
    super("This browser has no push subscription.");
    this.name = "NotSubscribedError";
  }
}

/** What the notifications page says when an action fails, as its message key. */
export type PushFailureKey =
  "tooManyTests" | "keysUnreadable" | "keysUnreadableOn" | "notSaved" | "failed";

/**
 * The words for a failed notifications action. While the household's key waits for an admin (`keys_unreadable`), a
 * device that's on is told to leave notifications on, since turning them off would lose its choices; one being turned
 * on is told it can't be yet. A test whose subscription isn't saved (here or on the server) asks to open the page again.
 *
 * @param error - What the action threw.
 * @param deviceOn - Whether notifications are on on this device.
 * @returns The message key.
 */
export function pushFailureKey(error: unknown, deviceOn: boolean): PushFailureKey {
  if (error instanceof NotSubscribedError) return "notSaved";
  if (!(error instanceof ApiError)) return "failed";
  switch (error.problem.code) {
    case "rate_limited":
      return "tooManyTests";
    case "keys_unreadable":
      return deviceOn ? "keysUnreadableOn" : "keysUnreadable";
    case "not_found":
      return "notSaved";
    default:
      return "failed";
  }
}

/** Where the browser keeps the endpoint it replaced until a save names it (#1947). */
const REPLACED_KEY = "lantern.push.replaced-endpoint";

/**
 * The storage a replaced endpoint is kept in.
 *
 * @returns localStorage, or undefined where reaching it throws (a private window, say).
 */
function deviceStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The endpoint of a subscription this browser replaced and hasn't yet named in a save that went through.
 *
 * @param storage - Where it's kept; nothing when there's none.
 * @returns The endpoint, or undefined.
 */
export function readReplaced(storage: Pick<Storage, "getItem"> | undefined): string | undefined {
  try {
    return storage?.getItem(REPLACED_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps, or forgets, the endpoint of the subscription this browser replaced. It's kept from before the unsubscribe until
 * a save naming it goes through, so a failed subscribe or save doesn't lose the choices it carries (#1947).
 *
 * @param storage - Where it's kept; nothing happens without one.
 * @param endpoint - The endpoint, or null to forget it.
 */
export function keepReplaced(
  storage: Pick<Storage, "setItem" | "removeItem"> | undefined,
  endpoint: string | null,
): void {
  try {
    if (endpoint === null) storage?.removeItem(REPLACED_KEY);
    else storage?.setItem(REPLACED_KEY, endpoint);
  } catch {
    // Storage that refuses only loses the carry-over; the subscription still saves.
  }
}

/**
 * Whether a subscription was made with the household's current key. The server replaces its pair when the old one
 * can't be read after a restore (#1938), and a push service refuses whatever the new pair signs for a subscription
 * made with the old one. A browser that doesn't say which key it used is taken as current.
 *
 * @param subscriptionKey - The subscription's `options.applicationServerKey`.
 * @param publicKey - The household's key, base64url, from GET /api/v1/push/key.
 * @returns Whether they're the same.
 */
export function madeWithKey(subscriptionKey: ArrayBuffer | null, publicKey: string): boolean {
  if (subscriptionKey === null) return true;
  const want = keyBytes(publicKey);
  const have = new Uint8Array(subscriptionKey);
  return have.length === want.length && have.every((byte, index) => byte === want[index]);
}

/**
 * This browser's subscription for the household's current key: the one it has, or a new one in place of one made
 * with a key the server has since replaced. Only call it once permission is granted.
 *
 * @param worker - The service worker's registration.
 * @param publicKey - The household's key, base64url.
 * @returns The subscription, and the endpoint of the one it replaced, if it did.
 * @throws Error when the browser can't subscribe.
 * Network calls: the browser's own push service, when it subscribes or unsubscribes.
 */
async function currentSubscription(
  worker: ServiceWorkerRegistration,
  publicKey: string,
): Promise<{ readonly subscription: PushSubscription; readonly replaces?: string }> {
  const existing = await worker.pushManager.getSubscription();
  if (existing !== null && madeWithKey(existing.options.applicationServerKey, publicKey)) {
    return { subscription: existing };
  }
  // Kept before the unsubscribe, so a subscribe or save that fails still names it next time (#1947).
  if (existing !== null) keepReplaced(deviceStorage(), existing.endpoint);
  await existing?.unsubscribe();
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  // The old endpoint goes with the new one, so the server carries its prefs across (#1942).
  return existing === null ? { subscription } : { subscription, replaces: existing.endpoint };
}

/**
 * Turns notifications on here: asks the browser, subscribes with the household's key, and saves the subscription for
 * the signed-in member. Call it from a press.
 *
 * @returns The state after: `on`, or `blocked` or `off` when permission wasn't given.
 * @throws ApiError when the server refuses; Error when the browser can't subscribe.
 * Network calls: GET /api/v1/push/key, the browser's own push service, then PUT /api/v1/push/subscriptions.
 */
export async function turnPushOn(): Promise<PushDeviceState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const worker = await registration();
  if (worker === undefined) return "no-worker";
  const { publicKey } = await apiFetch(pushKeySchema, "/push/key");
  const current = await currentSubscription(worker, publicKey);
  const replaces = current.replaces ?? readReplaced(deviceStorage());
  await apiFetch(pushSubscriptionSchema, "/push/subscriptions", {
    method: "PUT",
    body: { ...bodyOf(current.subscription), ...(replaces === undefined ? {} : { replaces }) },
  });
  keepReplaced(deviceStorage(), null);
  return "on";
}

/**
 * Saves this browser's subscription again for whoever is signed in: the server may have dropped it (a push service
 * said it ended, or the household's key pair was replaced after a restore, #1938) or saved it for someone who signed
 * in here before. One made with a key the server replaced is made again with the current key first. Saving without
 * prefs keeps the signed-in member's own.
 *
 * @returns Resolves once saved, or at once when the browser has no subscription.
 * @throws ApiError when the server refuses; Error when the browser can't subscribe again.
 * Network calls: GET /api/v1/push/key, the browser's push service when it subscribes again, and PUT
 *   /api/v1/push/subscriptions.
 */
export async function resavePush(): Promise<void> {
  const worker = await registration();
  const existing = await worker?.pushManager.getSubscription();
  if (worker === undefined || existing === null || existing === undefined) return;
  // A subscription made with a key the server replaced is made again with the new one; permission was given for it.
  const { publicKey } = await apiFetch(pushKeySchema, "/push/key");
  const current = await currentSubscription(worker, publicKey);
  const replaces = current.replaces ?? readReplaced(deviceStorage());
  await apiFetch(pushSubscriptionSchema, "/push/subscriptions", {
    method: "PUT",
    body: { ...bodyOf(current.subscription), ...(replaces === undefined ? {} : { replaces }) },
  });
  keepReplaced(deviceStorage(), null);
}

/**
 * What this browser is told of, as the server keeps it.
 *
 * @returns The prefs, or null when the browser has no subscription.
 * @throws ApiError: 404 when the server has no subscription for this browser and the person.
 * Network calls: GET /api/v1/push/subscriptions.
 */
export async function readDevicePrefs(): Promise<PushPrefs | null> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription === null || subscription === undefined) return null;
  const saved = await apiFetch(pushSubscriptionSchema, "/push/subscriptions", {
    query: { endpoint: subscription.endpoint },
  });
  return saved.prefs;
}

/**
 * Saves what this browser is told of, whole.
 *
 * @param prefs - Every field, as the page holds them.
 * @returns The prefs as saved.
 * @throws ApiError when the server refuses; Error when the browser has no subscription.
 * Network calls: PUT /api/v1/push/subscriptions.
 */
export async function saveDevicePrefs(prefs: PushPrefs): Promise<PushPrefs> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription === null || subscription === undefined) {
    throw new Error("This browser has no subscription.");
  }
  const saved = await apiFetch(pushSubscriptionSchema, "/push/subscriptions", {
    method: "PUT",
    body: { ...bodyOf(subscription), prefs },
  });
  return saved.prefs;
}

/**
 * Turns notifications off here: removes the subscription from the server, then from the browser. Signing out does it
 * too, so the next person in this browser doesn't get the last one's notifications.
 *
 * @returns Resolves once both are gone; a browser that had none resolves at once.
 * @throws ApiError when the server can't be reached; the browser's subscription is kept, so it can be tried again.
 * Network calls: DELETE /api/v1/push/subscriptions.
 */
export async function turnPushOff(): Promise<void> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription === null || subscription === undefined) return;
  await apiFetch(z.undefined(), "/push/subscriptions", {
    method: "DELETE",
    query: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}

/**
 * Asks the server for a test notification to this browser.
 *
 * @returns Resolves once it's queued; it arrives within a few seconds.
 * @throws ApiError: 404 when this browser isn't saved for the person, 422 `rate_limited` after a few tries.
 * Network calls: POST /api/v1/push/test.
 */
export async function sendTestPush(): Promise<void> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  // None, as after a subscribe that failed partway through a re-save: nothing to test, so it isn't "Sent" (#1950).
  if (subscription === null || subscription === undefined) throw new NotSubscribedError();
  await apiFetch(z.undefined(), "/push/test", {
    method: "POST",
    body: { endpoint: subscription.endpoint },
  });
}
