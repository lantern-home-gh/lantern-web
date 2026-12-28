// route.ts: GET /api/v1/devices/pairing-codes/:code: the display polls its code with its nonce, in a header; once an
// admin has approved it, the answer carries the device and sets the device cookie.

import { ValidationFailedError, deviceCookie, getDb, pollPairingCode } from "@app/core";
import {
  PAIRING_NONCE_HEADER,
  pairingCodeParamsSchema,
  pairingNonceSchema,
  type PairingPollResponse,
} from "@app/shared";
import { cookiesAreSecure } from "@/server/device-cookie";
import { defineRoute, json } from "@/server/route";

export const dynamic = "force-dynamic";

interface Params {
  code: string;
}

/**
 * Pending, or approved with the device. 404 for an unknown, expired, or claimed code; 403 `wrong_nonce` for a poll
 * from anyone but the display that asked; 422 `nonce_required` for a poll without the nonce in its header. The query
 * string is never read, so the nonce can't end up in a proxy's access log (ASVS 14.2.1).
 */
export const GET = defineRoute<undefined, undefined, Params>({
  method: "GET",
  auth: "public",
  params: pairingCodeParamsSchema,
  handler: async ({ params, request }) => {
    const nonce = pairingNonceSchema.safeParse(request.headers.get(PAIRING_NONCE_HEADER));
    if (!nonce.success) {
      throw new ValidationFailedError("The poll needs the display's nonce.", "nonce_required");
    }
    const result = await pollPairingCode(getDb(), params.code, nonce.data);
    if (result.status === "pending") {
      const pending: PairingPollResponse = { status: "pending" };
      return pending;
    }
    const approved: PairingPollResponse = { status: "approved", device: result.device };
    const response = json(approved);
    response.headers.append("Set-Cookie", deviceCookie(result.token, cookiesAreSecure()));
    return response;
  },
});
