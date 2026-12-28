// route.ts: POST /api/v1/devices/pairing-codes: an unpaired display asks for the code it shows.

import { createPairingCode, getDb } from "@app/core";
import { pairingRequestSchema, type PairingRequest } from "@app/shared";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

/** Makes a code for the display; public, since the display has no credential yet. 409 when too many are pending. */
export const POST = defineRoute<PairingRequest>({
  method: "POST",
  auth: "public",
  body: pairingRequestSchema,
  handler: async ({ request, body }) =>
    json(await createPairingCode(getDb(), body, request.headers.get("user-agent")), 201),
});
