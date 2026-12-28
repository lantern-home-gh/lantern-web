// inbox-writes.ts: the writes Settings → Inbox makes: testing and saving the mailbox, and disconnecting it. Online
// only; each refreshes the connection and the log through the `inbox` prefix.
"use client";

import { apiFetch, inboxConnectionResponseSchema, type InboxConnect } from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Logs in to the mailbox and saves it (`PUT /settings/inbox`). Without a password, the stored one is kept, for the
 * same server, port, security, and login.
 *
 * @returns The mutation; its input is the body.
 */
export function useConnectInbox() {
  return useApiMutation(
    (body: InboxConnect, headers) =>
      apiFetch(inboxConnectionResponseSchema, "/settings/inbox", { method: "PUT", body, headers }),
    ["inbox"],
  );
}

/**
 * Disconnects the mailbox (`DELETE /settings/inbox`): its password is deleted, and the watcher stops.
 *
 * @returns The mutation; its input is empty.
 */
export function useDisconnectInbox() {
  return useApiMutation(
    (_input: object, headers) =>
      apiFetch(z.undefined(), "/settings/inbox", { method: "DELETE", headers }),
    ["inbox"],
  );
}
