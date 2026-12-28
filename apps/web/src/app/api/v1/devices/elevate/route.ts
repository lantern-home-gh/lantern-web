// route.ts: POST and DELETE /api/v1/devices/elevate: a display unlocks with a member's PIN, and locks again.

import { elevateDevice, endElevation, getDb } from "@app/core";
import { elevateRequestSchema, type DeviceElevation, type ElevateRequest } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * Elevates the calling display with the member's PIN; 403 `wrong_pin`, `pin_locked`, `pin_not_allowed`, or
 * `rate_limited`, and 403 for anyone who isn't a display.
 */
export const POST = defineRoute<ElevateRequest>({
  method: "POST",
  auth: "required",
  body: elevateRequestSchema,
  handler: ({ principal, body }): Promise<DeviceElevation> =>
    elevateDevice(getDb(), principal, body),
});

/** Ends the calling display's elevation and answers 204, elevated or not. */
export const DELETE = defineRoute({
  method: "DELETE",
  auth: "required",
  handler: async ({ principal }) => {
    await endElevation(getDb(), principal);
    return noContent();
  },
});
