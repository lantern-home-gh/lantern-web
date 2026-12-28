// route.ts: /api/v1/devices/:id: one display, its name and settings, and revocation.

import { getDb, getDevice, revokeDevice, updateDevice } from "@app/core";
import { deviceParamsSchema, deviceUpdateSchema, type DeviceUpdate } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  id: string;
}

/** One display. Admins, or the display itself; 404 for an unknown id. */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "required",
  params: deviceParamsSchema,
  handler: ({ principal, params }) => getDevice(getDb(), principal, params.id),
});

/** Renames a display or changes its settings. Admins only. */
export const PATCH = defineRoute<DeviceUpdate, undefined, Params>({
  method: "PATCH",
  auth: "required",
  params: deviceParamsSchema,
  body: deviceUpdateSchema,
  handler: ({ principal, params, body }) => updateDevice(getDb(), principal, params.id, body),
});

/** Revokes the display's credential and answers 204. Admins only; 404 when already revoked. */
export const DELETE = defineRoute<undefined, undefined, Params>({
  method: "DELETE",
  auth: "required",
  params: deviceParamsSchema,
  handler: async ({ principal, params }) => {
    await revokeDevice(getDb(), principal, params.id);
    return noContent();
  },
});
