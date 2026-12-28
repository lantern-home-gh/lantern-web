// route.ts: PUT /api/v1/devices/current/screen: the display reports its screen's size when it loads, so photos are
// rendered for the largest screen they're shown on.

import { getDb, reportScreen } from "@app/core";
import { deviceScreenSchema, type DeviceScreen } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/** Records the calling display's screen in device pixels and answers 204; 403 for anyone who isn't a display. */
export const PUT = defineRoute<DeviceScreen>({
  method: "PUT",
  auth: "required",
  body: deviceScreenSchema,
  handler: async ({ principal, body }) => {
    await reportScreen(getDb(), principal, body);
    return noContent();
  },
});
