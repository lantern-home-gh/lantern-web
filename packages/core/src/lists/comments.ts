// comments.ts: an item's thread: adding a comment, and deleting one.

// LST-13 (docs/decisions/2067-item-comments.md). Reading them is the board's (board.ts), which carries each item's.

import { commentLinks, nowInstant, type ListComment, type NewListComment } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { COMMENT_SELECT, toListComment } from "../db/lists";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { lockList } from "./board";

/**
 * The member a principal comments as: a signed-in member. A display comments for nobody, even with a PIN, since a
 * comment is signed and an elevation is whoever is standing at the kitchen screen.
 *
 * @param principal - Who asks.
 * @returns Their member id.
 * @throws ForbiddenError for a display, or a login without a member.
 */
function writerOf(principal: Principal): string {
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only someone signed in can comment, under their own name.");
  }
  return principal.memberId;
}

/**
 * Checks that an item is on a list, and not deleted.
 *
 * @param tx - The transaction.
 * @param listId - The list.
 * @param itemId - The item.
 * @throws NotFoundError when it isn't.
 */
async function checkItem(tx: Tx, listId: string, itemId: string): Promise<void> {
  const item = await tx.listItem.findFirst({
    where: { id: itemId, listId, deletedAt: null },
    select: { id: true },
  });
  if (item === null) throw new NotFoundError("There is no such item on this list.");
}

/**
 * Adds a comment to an item, on any kind of list, under the list's row lock as every item write is, so a replay sent
 * twice at once can't collide on its id. Its first links get a row each, for the worker to preview once the caller has
 * queued that (`queueLinkPreviews`).
 *
 * @param db - The database client.
 * @param principal - Who writes it: anyone signed in who may add list items, children included.
 * @param listId - The list.
 * @param itemId - The item.
 * @param input - The text, and optionally the comment's id, minted in the browser.
 * @returns The comment, and whether this call added it: the same id on the same item answers with the comment as it
 *   is.
 * @throws ForbiddenError for a display or the contributor; NotFoundError for a list or item that is missing or
 *   deleted; ConflictError `exists` for an id used on another item or by a deleted comment.
 *
 * Side effects: writes `list_item_comment` and `list_comment_link`; publishes a `list_item` notice.
 */
export async function addListComment(
  db: Db,
  principal: Principal,
  listId: string,
  itemId: string,
  input: NewListComment,
): Promise<{ readonly comment: ListComment; readonly created: boolean }> {
  authorize(principal, "lists.write");
  const memberId = writerOf(principal);
  return db.$transaction(async (tx) => {
    await lockList(tx, listId);
    await checkItem(tx, listId, itemId);
    if (input.id !== undefined) {
      const existing = await tx.listItemComment.findUnique({
        where: { id: input.id },
        select: { ...COMMENT_SELECT, listItemId: true, deletedAt: true },
      });
      if (existing !== null) {
        if (existing.listItemId !== itemId || existing.deletedAt !== null) {
          throw new ConflictError("A comment with this id is somewhere else.", "exists");
        }
        return { comment: toListComment(existing), created: false };
      }
    }
    const row = await tx.listItemComment.create({
      data: {
        ...(input.id === undefined ? {} : { id: input.id }),
        listItemId: itemId,
        memberId,
        text: input.text,
        // Made whether or not previews are on, so turning them on fills in those of comments already here.
        links: {
          create: commentLinks(input.text).map((url, position) => ({ url, position })),
        },
      },
      select: COMMENT_SELECT,
    });
    await publishChange(tx, ["list_item"], [itemId]);
    return { comment: toListComment(row), created: true };
  });
}

/**
 * Deletes a comment, softly. A second delete of the same comment does nothing.
 *
 * @param db - The database client.
 * @param principal - Whoever wrote it, or an adult or admin for anyone's (`records.delete`).
 * @param listId - The list.
 * @param itemId - The item.
 * @param commentId - The comment.
 * @throws ForbiddenError for a child deleting someone else's, or a display without a PIN; NotFoundError for a list or
 *   item that is missing or deleted, or a comment that was never on it.
 *
 * Side effects: writes `list_item_comment` and `audit_log` (whose comment it was, not what it said); publishes a
 * `list_item` notice.
 */
export async function deleteListComment(
  db: Db,
  principal: Principal,
  listId: string,
  itemId: string,
  commentId: string,
): Promise<void> {
  authorize(principal, "records.read");
  await db.$transaction(async (tx) => {
    await lockList(tx, listId);
    await checkItem(tx, listId, itemId);
    const comment = await tx.listItemComment.findFirst({
      where: { id: commentId, listItemId: itemId },
      select: { memberId: true, deletedAt: true },
    });
    if (comment === null) throw new NotFoundError("There is no such comment on this item.");
    const own =
      principal.kind === "user" &&
      principal.memberId !== null &&
      principal.memberId === comment.memberId;
    authorize(principal, own ? "lists.write" : "records.delete");
    if (comment.deletedAt !== null) return;
    await tx.listItemComment.update({
      where: { id: commentId },
      data: { deletedAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "list_item_comment.delete",
      entity: "list_item_comment",
      entityId: commentId,
      diff: { itemId, memberId: comment.memberId },
    });
    await publishChange(tx, ["list_item"], [itemId]);
  });
}
