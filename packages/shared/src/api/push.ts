// push.ts: Web Push on the wire: the household's public key, a browser's subscription with the kinds of notification
// it wants, and what its service worker receives.

import * as z from "zod";

/** The lead times a member can choose for event reminders, in minutes before the start. */
export const EVENT_REMINDER_LEADS = [5, 10, 15, 30, 60, 120] as const;

/**
 * What one browser wants to be told of. Every kind is off until its member turns it on there (APP-4's opt-in), and a
 * stored blob missing a field reads with its default, so a kind added later starts off too.
 */
export const pushPrefsSchema = z.object({
  /** A reward was requested; only for those who decide requests (RWD-4). */
  rewardRequests: z.boolean().default(false),
  /** A request of the member's own was approved or denied. */
  rewardDecisions: z.boolean().default(false),
  /** Before the member's timed events, and the household's (CAL-11). */
  eventReminders: z.boolean().default(false),
  /** How long before an event its reminder comes. */
  eventLeadMinutes: z.literal([...EVENT_REMINDER_LEADS]).default(15),
  /** The member's own chores, at their due times (#535). */
  choreReminders: z.boolean().default(false),
  /** Anyone's chores, the children's, and those of members without a login, for an adult who reminds the household. */
  householdChoreReminders: z.boolean().default(false),
  /** Whether a notification may name what it's about (an event's title, a reward); otherwise it says only its kind. */
  showDetails: z.boolean().default(false),
});

export type PushPrefs = z.infer<typeof pushPrefsSchema>;

/** Every kind off, as a browser starts. */
export const DEFAULT_PUSH_PREFS: PushPrefs = pushPrefsSchema.parse({});

/** Base64url without padding, as browsers give a subscription's keys. */
const base64UrlSchema = z.string().regex(/^[A-Za-z0-9_-]+$/u);

/** A subscription's keys, as `PushSubscription.toJSON()` gives them: unpadded, so each length fixes its octets. */
export const pushSubscriptionKeysSchema = z.object({
  /** The browser's P-256 public key, 65 octets uncompressed (87 characters). */
  p256dh: base64UrlSchema.length(87),
  /** The browser's authentication secret, 16 octets (22 characters). */
  auth: base64UrlSchema.length(22),
});

/** A push service's address: https only, as every browser's is, and no longer than its column. */
export const pushEndpointSchema = z.url({ protocol: /^https$/u }).max(2048);

/** `PUT /api/v1/push/subscriptions`: this browser's subscription, saved for the signed-in user. */
export const pushSubscriptionBodySchema = z.object({
  endpoint: pushEndpointSchema,
  keys: pushSubscriptionKeysSchema,
  /** Left out, the browser keeps what it had, or starts with every kind off. */
  prefs: pushPrefsSchema.optional(),
  /**
   * The endpoint of the subscription this one replaces, one made with a key pair the server has since replaced
   * (#1942): its prefs come across when it's the same person's, and it's removed.
   */
  replaces: pushEndpointSchema.optional(),
});

export type PushSubscriptionBody = z.infer<typeof pushSubscriptionBodySchema>;

/** The query naming a browser's subscription, for reading or removing it. */
export const pushEndpointQuerySchema = z.object({ endpoint: pushEndpointSchema });

/** `POST /api/v1/push/test`: the browser to send a test notification to. */
export const pushTestBodySchema = z.object({ endpoint: pushEndpointSchema });

export type PushTestBody = z.infer<typeof pushTestBodySchema>;

/** A saved subscription, as its own browser reads it back: never its keys. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string(),
  prefs: pushPrefsSchema,
});

export type PushSubscription = z.infer<typeof pushSubscriptionSchema>;

/** `GET /api/v1/push/key`: the household's VAPID public key, for `PushManager.subscribe`. */
export const pushKeySchema = z.object({ publicKey: z.string() });

export type PushKey = z.infer<typeof pushKeySchema>;

/**
 * What the service worker receives, decrypted: the words to show and where a tap goes. Kept small, since it passes
 * through the browser vendor's push service (SPEC Section 9).
 */
export const pushPayloadSchema = z.object({
  title: z.string().max(120),
  body: z.string().max(240),
  /** The page a tap opens: a path on Lantern itself, never another site's (`//host` is refused). */
  path: z.string().regex(/^\/(?!\/)/u),
  /** Replaces a notification with the same tag still on screen, such as a second reminder for one event. */
  tag: z.string().max(64).optional(),
});

export type PushPayload = z.infer<typeof pushPayloadSchema>;
