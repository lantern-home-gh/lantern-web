// mutations.ts: the writes Calendar feeds makes through /api/v1/calendar-feeds, each once per attempt.

import {
  apiFetch,
  outboundFeedSchema,
  outboundFeedWithLinkSchema,
  type NewOutboundFeedBody,
  type OutboundFeed,
  type OutboundFeedUpdate,
  type OutboundFeedWithLink,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Makes a feed (`POST /calendar-feeds`); the answer carries its link, the only time it is shown.
 *
 * @returns The mutation; its input is the body.
 */
export function useCreateFeed() {
  return useApiMutation(
    (body: NewOutboundFeedBody, headers): Promise<OutboundFeedWithLink> =>
      apiFetch(outboundFeedWithLinkSchema, "/calendar-feeds", { method: "POST", body, headers }),
    ["outbound_feed"],
  );
}

/**
 * Changes a feed (`PATCH /calendar-feeds/:id`).
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateFeed() {
  return useApiMutation(
    ({ id, body }: { id: string; body: OutboundFeedUpdate }, headers): Promise<OutboundFeed> =>
      apiFetch(outboundFeedSchema, `/calendar-feeds/${id}`, { method: "PATCH", body, headers }),
    ["outbound_feed"],
  );
}

/**
 * Gives a feed a new link (`POST /calendar-feeds/:id/rotate-token`); the old one stops working.
 *
 * @returns The mutation; its input is the id.
 */
export function useRotateFeed() {
  return useApiMutation(
    ({ id }: { id: string }, headers): Promise<OutboundFeedWithLink> =>
      apiFetch(outboundFeedWithLinkSchema, `/calendar-feeds/${id}/rotate-token`, {
        method: "POST",
        headers,
      }),
    ["outbound_feed"],
  );
}

/**
 * Revokes a feed (`DELETE /calendar-feeds/:id`).
 *
 * @returns The mutation; its input is the id.
 */
export function useRevokeFeed() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(z.undefined(), `/calendar-feeds/${id}`, { method: "DELETE", headers }),
    ["outbound_feed"],
  );
}
