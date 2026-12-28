// route.ts: GET /api/v1/inbox/messages: a page of the inbox's processing log, newest first, with what became of each
// message.

import { getDb, listInboxMessages } from "@app/core";
import { inboxMessagesQuerySchema, type InboxMessage, type InboxMessagesQuery } from "@app/shared";
import { defineRoute } from "@/server/route";

export const dynamic = "force-dynamic";

/**
 * A page of the log (`?after=<the last message seen>`), 50 at a time, newest first, and the id to ask for the next
 * page with, or null after the last. Admins only (403 otherwise).
 */
export const GET = defineRoute<undefined, InboxMessagesQuery>({
  method: "GET",
  auth: "required",
  query: inboxMessagesQuerySchema,
  handler: ({ principal, query }): Promise<{ messages: InboxMessage[]; next: string | null }> =>
    listInboxMessages(getDb(), principal, query.after),
});
