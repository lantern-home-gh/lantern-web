// route.ts: GET /api/v1/push/key: the household's VAPID public key, which a browser subscribes to notifications with.

import { getDb, subscriptionKey } from "@app/core";
import type { PushKey } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * The public key. For a signed-in member: 403 for a display, a contributor, or a login without a member. Side effects:
 * makes the key pair if the worker hasn't yet.
 */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<PushKey> => ({
    publicKey: await subscriptionKey(getDb(), principal),
  }),
});
