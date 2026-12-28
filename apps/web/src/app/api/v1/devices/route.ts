// route.ts: GET /api/v1/devices: every paired display, for the Displays settings screen.

import { getDb, listDevices } from "@app/core";
import type { Device } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/** The displays, newest first, revoked ones included. Admins only. */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: ({ principal }): Promise<Device[]> => listDevices(getDb(), principal),
});
