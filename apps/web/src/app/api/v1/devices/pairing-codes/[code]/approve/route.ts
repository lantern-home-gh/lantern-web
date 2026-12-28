// route.ts: POST /api/v1/devices/pairing-codes/:code/approve: an admin names and approves a display.

import { approvePairingCode, getDb } from "@app/core";
import {
  pairingApproveRequestSchema,
  pairingCodeParamsSchema,
  type PairingApproveRequest,
} from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  code: string;
}

/** Creates the device and answers 201 with it. Admins only (403 `admin_only`); 404 for a code that isn't live. */
export const POST = defineRoute<PairingApproveRequest, undefined, Params>({
  method: "POST",
  auth: "required",
  params: pairingCodeParamsSchema,
  body: pairingApproveRequestSchema,
  handler: async ({ principal, params, body }) =>
    json(await approvePairingCode(getDb(), principal, params.code, body), 201),
});
