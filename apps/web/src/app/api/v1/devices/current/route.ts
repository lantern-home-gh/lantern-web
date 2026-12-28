// route.ts: GET /api/v1/devices/current: the display asks about itself, to show its name and read its settings.

import { ForbiddenError, getDb, getDevice } from "@app/core";
import type { Device } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The calling display's own record; 403 for anyone who isn't a display. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Device> => {
    if (principal.kind !== "device" && principal.kind !== "device-elevated") {
      throw new ForbiddenError("Only a display has a device record.");
    }
    return getDevice(getDb(), principal, principal.deviceId);
  },
});
