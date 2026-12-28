// messages.ts: the inbox's processing log as Settings reads it: each message the watcher read, newest first,
// with what became of it.

import { inboxActionSchema, type InboxAction, type InboxMessage } from "@app/shared";
import type { Db } from "../db";
import { toInstant } from "../db/dates";
import { authorize } from "../permissions";
import type { Principal } from "../principal";

/** Messages per page of the log. */
export const INBOX_PAGE_SIZE = 50;

/**
 * A row's stored actions, each read through its schema: one the server no longer knows is left out rather than
 * failing the page.
 *
 * @param stored - The `actions` column.
 * @returns The actions read.
 */
function actionsOf(stored: unknown): InboxAction[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((action: unknown) => {
    const parsed = inboxActionSchema.safeParse(action);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * A page of the processing log, newest first: by id, which is UUIDv7, so in the order the watcher read them.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param after - The last id of the page before; the newest page without one.
 * @returns The page, and the id to ask for the next with, or null after the last.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function listInboxMessages(
  db: Db,
  principal: Principal,
  after?: string,
): Promise<{ messages: InboxMessage[]; next: string | null }> {
  authorize(principal, "settings.manage");
  const rows = await db.inboxMessage.findMany({
    where: after === undefined ? {} : { id: { lt: after } },
    orderBy: { id: "desc" },
    take: INBOX_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, INBOX_PAGE_SIZE);
  return {
    messages: page.map((row) => ({
      id: row.id,
      from: row.fromAddress,
      subject: row.subject,
      receivedAt: toInstant(row.receivedAt),
      status: row.status,
      actions: actionsOf(row.actions),
    })),
    next: rows.length > INBOX_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
  };
}
