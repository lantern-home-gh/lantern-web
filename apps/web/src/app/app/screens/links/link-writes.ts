// link-writes.ts: the writes Settings → Linked households makes: an invitation, accepting another's, sharing a calendar
// or an album with a link and stopping, and unlinking. Online only: each one reaches the other household or waits on it.
"use client";

import {
  apiFetch,
  linkInvitationResponseSchema,
  linkResponseSchema,
  type LinkAccept,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Makes an invitation (`POST /links/invitations`): a code that works once within the hour.
 *
 * @returns The mutation; its answer is the code and when it stops working.
 */
export function useCreateInvitation() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(linkInvitationResponseSchema, "/links/invitations", { method: "POST", headers }),
    [],
  );
}

/**
 * Accepts another household's invitation (`POST /links`), which the server takes to that household.
 *
 * @returns The mutation; its input is the code as pasted.
 */
export function useAcceptInvitation() {
  return useApiMutation(
    (input: LinkAccept, headers) =>
      apiFetch(linkResponseSchema, "/links", { method: "POST", body: input, headers }),
    ["link"],
  );
}

/**
 * Shares one of this household's local calendars or Immich albums with a link, or stops
 * (`PUT`/`DELETE /links/:id/calendars/:calendarId` or `/links/:id/albums/:albumId`); the worker pushes it within a
 * minute, and stopping tells the other household to remove its copy.
 *
 * @returns The mutation; its input is the link, what to share, and whether to.
 */
export function useShareWithLink() {
  return useApiMutation(
    (
      input: {
        linkId: string;
        kind: "calendars" | "albums";
        id: string;
        shared: boolean;
      },
      headers,
    ) =>
      apiFetch(z.undefined(), `/links/${input.linkId}/${input.kind}/${input.id}`, {
        method: input.shared ? "PUT" : "DELETE",
        headers,
      }),
    ["link"],
  );
}

/**
 * Ends a link (`DELETE /links/:id`), telling the other household; what each shared with the other goes from both.
 *
 * @returns The mutation; its input is the link.
 */
export function useUnlink() {
  return useApiMutation(
    (input: { id: string }, headers) =>
      apiFetch(z.undefined(), `/links/${input.id}`, { method: "DELETE", headers }),
    ["link", "calendar", "album"],
  );
}
