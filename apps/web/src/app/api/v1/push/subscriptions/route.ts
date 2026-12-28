// route.ts: GET, PUT, and DELETE /api/v1/push/subscriptions: this browser's push subscription, read, saved with the
// kinds of notification it wants, and removed.

import { getDb, readSubscription, removeSubscription, saveSubscription } from "@app/core";
import {
  pushEndpointQuerySchema,
  pushSubscriptionBodySchema,
  type PushSubscription,
  type PushSubscriptionBody,
} from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * This browser's subscription, named by `?endpoint=`, with its prefs. 404 when it isn't saved for the caller; 403 for
 * a display, a contributor, or a login without a member.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  query: pushEndpointQuerySchema,
  handler: ({ principal, query }): Promise<PushSubscription> =>
    readSubscription(getDb(), principal, query.endpoint),
});

/**
 * Saves this browser's subscription for the signed-in member, taking it over from whoever signed in here before.
 * 403 as GET; 400 for an endpoint that isn't https or keys of the wrong length, 422 `invalid_push_keys` for a
 * `p256dh` that isn't a P-256 point. Side effects: as saveSubscription.
 */
export const PUT = defineRoute<PushSubscriptionBody>({
  method: "PUT",
  auth: "required",
  body: pushSubscriptionBodySchema,
  handler: ({ principal, body }): Promise<PushSubscription> =>
    saveSubscription(getDb(), principal, body),
});

/** Removes this browser's subscription, if it's the caller's, and answers 204 either way. 403 as GET. */
export const DELETE = defineRoute({
  method: "DELETE",
  auth: "required",
  query: pushEndpointQuerySchema,
  handler: async ({ principal, query }) => {
    await removeSubscription(getDb(), principal, query.endpoint);
    return noContent();
  },
});
