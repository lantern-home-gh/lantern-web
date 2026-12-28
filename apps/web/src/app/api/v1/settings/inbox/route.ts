// route.ts: GET, PUT, and DELETE /api/v1/settings/inbox: the household's mailbox read without its password,
// tested and saved, and disconnected.

import { connectInbox, disconnectInbox, getDb, getInboxConnection } from "@app/core";
import { inboxConnectSchema, type InboxConnect, type InboxConnectionView } from "@app/shared";
import { defineRoute, noContent } from "@/server/route";

export const dynamic = "force-dynamic";

/** The connection, never its password, or null while no mailbox is connected. Admins only (403 otherwise). */
export const GET = defineRoute({
  method: "GET",
  auth: "required",
  handler: async ({ principal }): Promise<{ connection: InboxConnectionView | null }> => ({
    connection: await getInboxConnection(getDb(), principal),
  }),
});

/**
 * Logs in to the mailbox and opens its folder, then saves it; without a password, the stored one is tested, for the
 * same server, port, security, and login only. Admins only (403 otherwise); 422 `password_required` without a password
 * to use, or with an IMAP code (`inbox_unauthorized`, `inbox_unreachable`, ...) when the test fails. Network calls and
 * side effects: as connectInbox.
 */
export const PUT = defineRoute<InboxConnect>({
  method: "PUT",
  auth: "required",
  body: inboxConnectSchema,
  handler: async ({ principal, body }): Promise<{ connection: InboxConnectionView }> => ({
    connection: await connectInbox(getDb(), principal, body),
  }),
});

/**
 * Disconnects the mailbox, repeatably (204): its password is deleted and the watcher stops. Admins only (403
 * otherwise). Side effects: as disconnectInbox.
 */
export const DELETE = defineRoute({
  method: "DELETE",
  auth: "required",
  handler: async ({ principal }) => {
    await disconnectInbox(getDb(), principal);
    return noContent();
  },
});
